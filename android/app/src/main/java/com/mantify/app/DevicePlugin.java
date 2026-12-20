package com.mantify.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.media.MediaScannerConnection;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Phone features the web view can't reach by itself:
 *  - saving downloaded MP3s into the phone's Music/Mantify folder (where music players find them),
 *    sent in pieces so big songs don't use much memory;
 *  - the phone's Wi-Fi address, so the app can look for the Mantify server on the same Wi-Fi.
 */
@CapacitorPlugin(
    name = "MantifyDevice",
    permissions = { @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }) }
)
public class DevicePlugin extends Plugin {

    private static final String FOLDER = "Mantify";

    private static final class Save {
        String name;
        Uri uri; // Android 10+
        File file; // Android 8 and 9
        OutputStream out;
    }

    private final Map<String, Save> saves = new ConcurrentHashMap<>();

    // ---------- saving files ----------

    /** { name, mime } -> { id }. Then saveChunk({ id, data: base64 }) as often as needed, then saveEnd({ id }). */
    @PluginMethod
    public void saveStart(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "storagePermissionDone");
            return;
        }
        startSave(call);
    }

    @PermissionCallback
    private void storagePermissionDone(PluginCall call) {
        if (getPermissionState("storage") == PermissionState.GRANTED) startSave(call);
        else call.reject("Allow Mantify to use storage to save songs to your phone.");
    }

    private void startSave(PluginCall call) {
        String name = safeName(call.getString("name", "track.mp3"));
        String mime = call.getString("mime", "audio/mpeg");
        Save s = new Save();
        s.name = name;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MUSIC + "/" + FOLDER);
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                ContentResolver resolver = getContext().getContentResolver();
                s.uri = resolver.insert(MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
                if (s.uri == null) throw new IllegalStateException("no room in the Music folder");
                s.out = resolver.openOutputStream(s.uri);
                if (s.out == null) throw new IllegalStateException("the file could not be opened");
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC), FOLDER);
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("the Music folder could not be made");
                s.file = uniqueFile(dir, name);
                s.name = s.file.getName();
                s.out = new FileOutputStream(s.file);
            }
        } catch (Exception e) {
            discard(s);
            call.reject("Could not save the song to your phone: " + e.getMessage());
            return;
        }
        String id = UUID.randomUUID().toString();
        saves.put(id, s);
        JSObject r = new JSObject();
        r.put("id", id);
        call.resolve(r);
    }

    @PluginMethod
    public void saveChunk(PluginCall call) {
        Save s = saves.get(call.getString("id", ""));
        if (s == null) {
            call.reject("This save was cancelled.");
            return;
        }
        try {
            s.out.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            saves.remove(call.getString("id", ""));
            discard(s);
            call.reject("Could not save the song to your phone: " + e.getMessage());
        }
    }

    /** -> { name, folder } */
    @PluginMethod
    public void saveEnd(PluginCall call) {
        Save s = saves.remove(call.getString("id", ""));
        if (s == null) {
            call.reject("This save was cancelled.");
            return;
        }
        try {
            s.out.close();
            if (s.uri != null) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContext().getContentResolver().update(s.uri, v, null, null);
            } else if (s.file != null) {
                MediaScannerConnection.scanFile(getContext(), new String[] { s.file.getAbsolutePath() }, null, null);
            }
            JSObject r = new JSObject();
            r.put("name", s.name);
            r.put("folder", Environment.DIRECTORY_MUSIC + "/" + FOLDER);
            call.resolve(r);
        } catch (Exception e) {
            discard(s);
            call.reject("Could not save the song to your phone: " + e.getMessage());
        }
    }

    @PluginMethod
    public void saveAbort(PluginCall call) {
        Save s = saves.remove(call.getString("id", ""));
        if (s != null) discard(s);
        call.resolve();
    }

    private void discard(Save s) {
        try {
            if (s.out != null) s.out.close();
        } catch (Exception ignored) {}
        try {
            if (s.uri != null) getContext().getContentResolver().delete(s.uri, null, null);
            if (s.file != null) //noinspection ResultOfMethodCallIgnored
                s.file.delete();
        } catch (Exception ignored) {}
    }

    private static String safeName(String name) {
        String n = name.replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001f]+", " ").replaceAll("\\s+", " ").trim();
        if (n.isEmpty()) n = "track.mp3";
        return n.length() > 180 ? n.substring(0, 180) : n;
    }

    private static File uniqueFile(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) return f;
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 1; ; i++) {
            f = new File(dir, base + " (" + i + ")" + ext);
            if (!f.exists()) return f;
        }
    }

    // ---------- network ----------

    /** -> { addresses: ["192.168.1.37/24", ...] } for Wi-Fi and Ethernet connections. */
    @PluginMethod
    @SuppressWarnings("deprecation")
    public void localAddresses(PluginCall call) {
        JSArray list = new JSArray();
        try {
            ConnectivityManager cm = getContext().getSystemService(ConnectivityManager.class);
            for (Network n : cm.getAllNetworks()) {
                NetworkCapabilities caps = cm.getNetworkCapabilities(n);
                if (caps == null) continue;
                if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) continue;
                LinkProperties lp = cm.getLinkProperties(n);
                if (lp == null) continue;
                for (LinkAddress la : lp.getLinkAddresses()) {
                    InetAddress a = la.getAddress();
                    if (a instanceof Inet4Address && !a.isLoopbackAddress() && !a.isLinkLocalAddress()) {
                        list.put(a.getHostAddress() + "/" + la.getPrefixLength());
                    }
                }
            }
        } catch (Exception ignored) {}
        JSObject r = new JSObject();
        r.put("addresses", list);
        call.resolve(r);
    }
}
