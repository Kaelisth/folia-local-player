package studio.folia.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

public class PlaybackService extends Service {
    public static final String ACTION_SYNC = "studio.folia.player.SYNC";
    static final String ACTION_TRANSPORT = "studio.folia.player.TRANSPORT";
    static volatile boolean alive;

    private static final String CONTROL = "studio.folia.player.CONTROL.";
    private static final String CHANNEL = "folia.playback";
    private static final int NOTIFICATION_ID = 20;
    private static final long ACTIONS = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
        | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP | PlaybackState.ACTION_SEEK_TO
        | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SKIP_TO_NEXT;

    private final Handler main = new Handler(Looper.getMainLooper());
    private NotificationManager notifications;
    private MediaSession session;
    private PendingIntent openPlayer;
    private String trackId = "";
    private String title = "Folia";
    private String artist = "";
    private String album = "";
    private long duration;
    private Bitmap artwork;
    private boolean foreground;
    private boolean playing;
    private final Runnable demotePaused = () -> { if (!playing) demote(); };
    private final Runnable resumeTimeout = () -> {
        if (!playing) {
            if (trackId.isEmpty()) stopSelf();
            else demote();
        }
    };


    @Override public void onCreate() {
        super.onCreate();
        notifications = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            notifications.createNotificationChannel(
                new NotificationChannel(CHANNEL, "Folia playback", NotificationManager.IMPORTANCE_LOW));
        }
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        openPlayer = PendingIntent.getActivity(this, 0, launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        session = new MediaSession(this, "Folia");
        session.setSessionActivity(openPlayer);
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { requestPlay(); }
            @Override public void onPause() { dispatch("pause", 0); }
            @Override public void onSkipToPrevious() { dispatch("previous", 0); }
            @Override public void onSkipToNext() { dispatch("next", 0); }
            @Override public void onSeekTo(long position) { dispatch("seek", Math.max(0, position)); }
            @Override public void onStop() { stopPlayback(); }
        }, main);
        alive = true;
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_SYNC.equals(action)) {
            if (intent.getBooleanExtra("release", false)) {
                stopSelfResult(startId);
            } else if (intent.getBooleanExtra("artOnly", false)) {
                if (!trackId.isEmpty() && trackId.equals(intent.getStringExtra("trackId"))) {
                    artwork = readArtwork(intent);
                    publishMetadata();
                    notifications.notify(NOTIFICATION_ID, card());
                } else if (trackId.isEmpty()) {
                    stopSelfResult(startId);
                }
            } else {
                sync(intent);
            }
        } else if ((CONTROL + "play").equals(action)) {
            requestPlay();
        } else if ((CONTROL + "stop").equals(action)) {
            stopPlayback();
        } else if (action != null && action.startsWith(CONTROL) && !trackId.isEmpty()) {
            dispatch(action.substring(CONTROL.length()), 0);
        } else if (trackId.isEmpty()) {
            stopSelfResult(startId);
        }
        return START_NOT_STICKY;
    }

    private void sync(Intent intent) {
        boolean wasPlaying = playing;
        boolean wasEmpty = trackId.isEmpty();
        boolean metadataChanged = false;
        if (intent.getBooleanExtra("metadata", false)) {
            String newId = text(intent, "trackId");
            String newTitle = text(intent, "title");
            String newArtist = text(intent, "artist");
            String newAlbum = text(intent, "album");
            boolean newTrack = !newId.equals(trackId);
            metadataChanged = newTrack || !newTitle.equals(title) || !newArtist.equals(artist)
                || !newAlbum.equals(album) || intent.hasExtra("art");
            if (newTrack || intent.hasExtra("art")) artwork = readArtwork(intent);
            trackId = newId;
            title = newTitle.isEmpty() ? "Folia" : newTitle;
            artist = newArtist;
            album = newAlbum;
        }
        long newDuration = Math.max(0, intent.getLongExtra("duration", duration));
        metadataChanged |= duration != newDuration;
        duration = newDuration;
        playing = intent.getBooleanExtra("playing", false);
        if (wasEmpty && !playing && !foreground) {
            stopSelf();
            return;
        }
        if (metadataChanged) publishMetadata();
        long position = Math.max(0, intent.getLongExtra("position", 0));
        float speed = intent.getFloatExtra("speed", 1f);
        if (!(speed > 0f) || Float.isInfinite(speed)) speed = 1f;
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(ACTIONS)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                duration > 0 ? Math.min(position, duration) : position, playing ? speed : 0f,
                SystemClock.elapsedRealtime())
            .build());
        session.setActive(true);
        if (playing) {
            main.removeCallbacks(resumeTimeout);
            main.removeCallbacks(demotePaused);
            if (!foreground || !wasPlaying) promote();
            else if (metadataChanged) notifications.notify(NOTIFICATION_ID, card());
        } else {
            if (metadataChanged || wasPlaying) notifications.notify(NOTIFICATION_ID, card());
            // Brief pauses also occur while switching tracks. Let the new audio load
            // without losing foreground priority in the middle of a background skip.
            if (foreground && wasPlaying) {
                main.removeCallbacks(demotePaused);
                main.postDelayed(demotePaused, 3000);
            }
        }
    }

    private static String text(Intent intent, String key) {
        String result = intent.getStringExtra(key);
        return result == null ? "" : result;
    }

    private static Bitmap readArtwork(Intent intent) {
        byte[] bytes = intent.getByteArrayExtra("art");
        if (bytes == null || bytes.length == 0 || bytes.length > 256 * 1024) return null;
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || bounds.outWidth > 512 || bounds.outHeight > 512) return null;
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
    }

    private void publishMetadata() {
        MediaMetadata.Builder metadata = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_MEDIA_ID, trackId)
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, album)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, duration);
        if (artwork != null) metadata.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, artwork);
        session.setMetadata(metadata.build());
    }

    private PendingIntent control(String action) {
        Intent intent = new Intent(this, PlaybackService.class).setAction(CONTROL + action);
        if ("play".equals(action) && Build.VERSION.SDK_INT >= 26) {
            return PendingIntent.getForegroundService(this, 0, intent, PendingIntent.FLAG_IMMUTABLE);
        }
        return PendingIntent.getService(this, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    @SuppressWarnings("deprecation")
    private Notification card() {
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        return builder.setSmallIcon(R.drawable.ic_folia_notification)
            .setContentTitle(title).setContentText(artist).setSubText(album.isEmpty() ? null : album)
            .setLargeIcon(artwork).setContentIntent(openPlayer).setDeleteIntent(control("stop"))
            .setShowWhen(false).setOngoing(playing).setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_TRANSPORT).setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(android.R.drawable.ic_media_previous, "Previous", control("previous"))
            .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "Pause" : "Play", control(playing ? "pause" : "play"))
            .addAction(android.R.drawable.ic_media_next, "Next", control("next"))
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2))
            .build();
    }

    private void promote() {
        try {
            startForeground(NOTIFICATION_ID, card());
            foreground = true;
        } catch (IllegalStateException denied) {
            // Android can revoke a background start exemption while a callback is in flight.
            Log.w("Folia", "Playback service could not enter the foreground", denied);
            stopSelf();
        }
    }

    @SuppressWarnings("deprecation")
    private void demote() {
        if (foreground) {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_DETACH);
            else stopForeground(false);
            foreground = false;
        }
        notifications.notify(NOTIFICATION_ID, card());
    }

    private void requestPlay() {
        // A notification tap grants a foreground-start window. Promote now and
        // wait for the real audio element to confirm whether it actually played.
        main.removeCallbacks(demotePaused);
        promote();
        dispatch("play", 0);
        main.removeCallbacks(resumeTimeout);
        main.postDelayed(resumeTimeout, 4000);
    }

    private void dispatch(String action, long position) {
        Intent event = new Intent(ACTION_TRANSPORT).setPackage(getPackageName())
            .putExtra("action", action).putExtra("position", position);
        sendBroadcast(event, getPackageName() + ".permission.TRANSPORT");
    }

    private void stopPlayback() {
        dispatch("stop", 0);
        stopSelf();
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        stopPlayback();
        super.onTaskRemoved(rootIntent);
    }

    @SuppressWarnings("deprecation")
    @Override public void onDestroy() {
        alive = false;
        main.removeCallbacks(resumeTimeout);
        main.removeCallbacks(demotePaused);
        session.setActive(false);
        session.release();
        stopForeground(true);
        notifications.cancel(NOTIFICATION_ID);
        artwork = null;
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
