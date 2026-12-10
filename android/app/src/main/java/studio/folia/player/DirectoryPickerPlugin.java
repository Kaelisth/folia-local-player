package studio.folia.player;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "DirectoryPicker")
public class DirectoryPickerPlugin extends Plugin {
    private static final String[] COLUMNS = {
        Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE
    };
    private static final Pattern SUPPORTED = Pattern.compile(".*\\.(mp3|flac|m4a|ogg|wav|lrc|ttml|yrc|mp4|webm)$");

    @PluginMethod
    public void pick(PluginCall call) {
        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, pick, "receiveTree");
    }

    @ActivityCallback
    private void receiveTree(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent intent = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || intent == null || intent.getData() == null) {
            call.resolve(new JSObject().put("files", new JSArray()));
            return;
        }
        Uri tree = intent.getData();
        // The WebView reads authorized content streams and copies them into
        // IndexedDB. This does not need a persistent grant or storage permission.
        getBridge().execute(() -> {
            try {
                call.resolve(new JSObject().put("files", walk(tree)));
            } catch (Exception error) {
                call.reject("Could not read the selected folder.", error);
            }
        });
    }

    private JSArray walk(Uri tree) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        String id = DocumentsContract.getTreeDocumentId(tree);
        Uri root = DocumentsContract.buildDocumentUriUsingTree(tree, id);
        String rootName = "Music";
        try (Cursor cursor = resolver.query(root, COLUMNS, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && cursor.getString(1) != null) {
                rootName = cursor.getString(1);
            }
        }
        ArrayDeque<String[]> folders = new ArrayDeque<>();
        Set<String> visited = new HashSet<>();
        folders.add(new String[] {id, rootName});
        JSArray files = new JSArray();
        while (!folders.isEmpty()) {
            String[] folder = folders.removeFirst();
            if (!visited.add(folder[0])) continue;
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder[0]);
            try (Cursor cursor = resolver.query(children, COLUMNS, null, null, null)) {
                if (cursor == null) throw new IOException("The selected directory is unavailable.");
                while (cursor.moveToNext()) {
                    String childId = cursor.getString(0);
                    String name = cursor.getString(1);
                    if (name == null || childId == null) continue;
                    String path = folder[1] + "/" + name;
                    String type = cursor.getString(2);
                    if (Document.MIME_TYPE_DIR.equals(type)) {
                        folders.add(new String[] {childId, path});
                    } else if (SUPPORTED.matcher(name.toLowerCase(Locale.ROOT)).matches()) {
                        JSObject file = new JSObject();
                        file.put("uri", DocumentsContract.buildDocumentUriUsingTree(tree, childId).toString());
                        file.put("name", name);
                        file.put("path", path);
                        file.put("type", type);
                        files.put(file);
                    }
                }
            }
        }
        return files;
    }
}
