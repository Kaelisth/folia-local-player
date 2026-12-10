package studio.folia.player;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.BitmapFactory;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PlaybackControls")
public class PlaybackControlsPlugin extends Plugin {
    private Context app;
    private boolean requested;
    private boolean lastPlaying;
    private String currentId = "";
    private boolean destroyed;

    private final BroadcastReceiver transport = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            String action = intent.getStringExtra("action");
            if (action == null) return;
            JSObject payload = new JSObject().put("action", action);
            if ("seek".equals(action)) payload.put("position", intent.getLongExtra("position", 0));
            notifyListeners("transport", payload);
        }
    };

    @Override
    public void load() {
        app = getContext().getApplicationContext();
        ContextCompat.registerReceiver(app, transport, new IntentFilter(PlaybackService.ACTION_TRANSPORT),
            app.getPackageName() + ".permission.TRANSPORT", null, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    private Intent update() {
        return new Intent(app, PlaybackService.class).setAction(PlaybackService.ACTION_SYNC);
    }

    private static String text(PluginCall call, String key) {
        String value = call.getString(key, "");
        return value.length() > 2048 ? value.substring(0, 2048) : value;
    }

    @PluginMethod
    public synchronized void sync(PluginCall call) {
        boolean playing = call.getBoolean("playing", false);
        if (destroyed || (!playing && !requested && !PlaybackService.alive)) {
            call.resolve();
            return;
        }
        String id = text(call, "trackId");
        Intent state = update()
            .putExtra("metadata", true)
            .putExtra("trackId", id)
            .putExtra("title", text(call, "title"))
            .putExtra("artist", text(call, "artist"))
            .putExtra("album", text(call, "album"))
            .putExtra("position", Math.max(0L, call.getData().optLong("position", 0L)))
            .putExtra("duration", Math.max(0L, call.getData().optLong("duration", 0L)))
            .putExtra("speed", (float)call.getData().optDouble("speed", 1.0))
            .putExtra("playing", playing);
        try {
            if (playing && (!lastPlaying || !PlaybackService.alive)) {
                ContextCompat.startForegroundService(app, state);
            } else {
                app.startService(state);
            }
            currentId = id;
            lastPlaying = playing;
            requested = true;
            call.resolve();
        } catch (IllegalStateException | SecurityException error) {
            lastPlaying = false;
            call.reject("Android could not start the media controls.", error);
        }
    }

    @PluginMethod
    public synchronized void artwork(PluginCall call) {
        String id = text(call, "trackId");
        String encoded = call.getString("jpeg", "");
        if (destroyed || !requested || !id.equals(currentId) || encoded.length() > 131072) {
            call.resolve();
            return;
        }
        try {
            byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
            if (bounds.outWidth > 0 && bounds.outHeight > 0 && bounds.outWidth <= 256 && bounds.outHeight <= 256) {
                app.startService(update().putExtra("artOnly", true)
                    .putExtra("trackId", id).putExtra("art", bytes));
            }
            call.resolve();
        } catch (IllegalStateException | SecurityException | IllegalArgumentException error) {
            call.reject("Android could not update the notification cover.", error);
        }
    }

    @PluginMethod
    public synchronized void stop(PluginCall call) {
        stopSession();
        call.resolve();
    }

    private void stopSession() {
        if (requested || PlaybackService.alive) {
            try {
                // Queue release behind a just-started foreground-service intent.
                // This gives onStartCommand a chance to post its notification.
                app.startService(update().putExtra("release", true));
            } catch (IllegalStateException | SecurityException error) {
                app.stopService(update());
            }
        }
        requested = false;
        lastPlaying = false;
        currentId = "";
    }

    @Override
    protected synchronized void handleOnDestroy() {
        destroyed = true;
        stopSession();
        app.unregisterReceiver(transport);
    }
}
