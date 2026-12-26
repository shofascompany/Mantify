package com.mantify.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.ContentObserver;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.media.MediaRouter2;
import android.media.MediaScannerConnection;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.Settings;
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
 *  - the songs on this phone: asking for access to them, and listing them (LocalMusic);
 *  - saving downloaded MP3s into the phone's Music/Mantify folder (where music players find them),
 *    sent in pieces so big songs don't use much memory;
 *  - the phone's Wi-Fi address, so the app can look for the Mantify server on the same Wi-Fi;
 *  - the phone's media volume, and Android's own list of speakers and headphones;
 *  - opening Google's login page in the phone's browser ("Continue with Google").
 */
@CapacitorPlugin(
    name = "MantifyDevice",
    permissions = {
        @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }),
        @Permission(alias = "music", strings = { Manifest.permission.READ_MEDIA_AUDIO }), // Android 13 and newer
        @Permission(alias = "musicOld", strings = { Manifest.permission.READ_EXTERNAL_STORAGE }), // Android 8 to 12
    }
)
public class DevicePlugin extends Plugin {

    // ---------- audio output route (phone speaker / Bluetooth / headphones) ----------

    private AudioDeviceCallback audioCallback;
    private ContentObserver volumeObserver;
    private int lastVolume = -1;

    @Override
    public void load() {
        watchVolume();
        // Tell the web view whenever the output changes (headphones plugged in, Bluetooth connected...).
        try {
            AudioManager am = getContext().getSystemService(AudioManager.class);
            if (am == null) return;
            audioCallback = new AudioDeviceCallback() {
                @Override
                public void onAudioDevicesAdded(AudioDeviceInfo[] added) {
                    notifyListeners("audioOutput", currentOutput());
                }

                @Override
                public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) {
                    notifyListeners("audioOutput", currentOutput());
                }
            };
            am.registerAudioDeviceCallback(audioCallback, new Handler(Looper.getMainLooper()));
        } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        try {
            AudioManager am = getContext().getSystemService(AudioManager.class);
            if (am != null && audioCallback != null) am.unregisterAudioDeviceCallback(audioCallback);
            if (volumeObserver != null) getContext().getContentResolver().unregisterContentObserver(volumeObserver);
        } catch (Exception ignored) {}
    }

    // ---------- the phone's media volume ----------

    /** Tells the web view when the volume changes: the phone's buttons, or a Bluetooth speaker's own. */
    private void watchVolume() {
        try {
            volumeObserver = new ContentObserver(new Handler(Looper.getMainLooper())) {
                @Override
                public void onChange(boolean self) {
                    AudioManager am = getContext().getSystemService(AudioManager.class);
                    if (am == null) return;
                    int now = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                    if (now == lastVolume) return;
                    lastVolume = now;
                    notifyListeners("volume", volumeState(am));
                }
            };
            getContext().getContentResolver().registerContentObserver(Settings.System.CONTENT_URI, true, volumeObserver);
        } catch (Exception ignored) {}
    }

    private JSObject volumeState(AudioManager am) {
        int max = Math.max(1, am.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
        JSObject r = new JSObject();
        r.put("value", (double) am.getStreamVolume(AudioManager.STREAM_MUSIC) / max);
        return r;
    }

    /** -> { value: 0..1 } */
    @PluginMethod
    public void getVolume(PluginCall call) {
        AudioManager am = getContext().getSystemService(AudioManager.class);
        if (am == null) {
            call.reject("No volume control.");
            return;
        }
        call.resolve(volumeState(am));
    }

    /** { value: 0..1 } */
    @PluginMethod
    public void setVolume(PluginCall call) {
        AudioManager am = getContext().getSystemService(AudioManager.class);
        Double value = call.getDouble("value");
        if (am == null || value == null || value.isNaN()) {
            call.reject("No volume control.");
            return;
        }
        try {
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            int step = (int) Math.round(Math.max(0, Math.min(1, value)) * max);
            if (step == 0 && value > 0) step = 1; // quiet, not silent
            lastVolume = step; // our own change: the web view knows it already
            am.setStreamVolume(AudioManager.STREAM_MUSIC, step, 0);
            call.resolve();
        } catch (Exception e) {
            call.reject("The volume can't be changed right now."); // e.g. Do Not Disturb
        }
    }

    /** Opens Android's own list of outputs (phone speaker, headphones, Bluetooth speakers). */
    @PluginMethod
    public void switchOutput(PluginCall call) {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                if (Build.VERSION.SDK_INT >= 34 && MediaRouter2.getInstance(getContext()).showSystemOutputSwitcher()) {
                    call.resolve();
                    return;
                }
            } catch (Exception ignored) {}
            // Older phones: the volume panel (it has the output choice), then the Bluetooth settings.
            String[] screens = Build.VERSION.SDK_INT >= 29
                ? new String[] { Settings.Panel.ACTION_VOLUME, Settings.ACTION_BLUETOOTH_SETTINGS }
                : new String[] { Settings.ACTION_BLUETOOTH_SETTINGS };
            for (String screen : screens) {
                try {
                    getContext().startActivity(new Intent(screen).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    call.resolve();
                    return;
                } catch (Exception ignored) {}
            }
            call.reject("No output switcher.");
        });
    }

    /** -> { type, name }: where the sound is coming out right now. */
    @PluginMethod
    public void audioOutput(PluginCall call) {
        call.resolve(currentOutput());
    }

    private JSObject currentOutput() {
        JSObject r = new JSObject();
        String type = "speaker";
        String name = "Phone speaker";
        try {
            AudioManager am = getContext().getSystemService(AudioManager.class);
            if (am != null) {
                AudioDeviceInfo best = null;
                int bestRank = -1;
                for (AudioDeviceInfo d : am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
                    if (!d.isSink()) continue;
                    int rank = rankOf(d.getType());
                    if (rank > bestRank) {
                        bestRank = rank;
                        best = d;
                    }
                }
                if (best != null && bestRank > 0) {
                    type = typeOf(best.getType());
                    name = labelOf(best, best.getType());
                }
            }
        } catch (Exception ignored) {}
        r.put("type", type);
        r.put("name", name);
        return r;
    }

    /** Higher wins: the route you actually hear when more than one output is connected. */
    private int rankOf(int t) {
        switch (t) {
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
            case AudioDeviceInfo.TYPE_BLE_HEADSET:
            case AudioDeviceInfo.TYPE_BLE_SPEAKER:
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
                return 5;
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_USB_ACCESSORY:
                return 4;
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
                return 3;
            case AudioDeviceInfo.TYPE_HDMI:
            case AudioDeviceInfo.TYPE_AUX_LINE:
                return 2;
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
                return 1;
            default:
                return 0;
        }
    }

    private String typeOf(int t) {
        switch (t) {
            case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
            case AudioDeviceInfo.TYPE_BLE_HEADSET:
            case AudioDeviceInfo.TYPE_BLE_SPEAKER:
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
                return "bluetooth";
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
            case AudioDeviceInfo.TYPE_USB_ACCESSORY:
                return "usb";
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
                return "headphones";
            case AudioDeviceInfo.TYPE_HDMI:
                return "hdmi";
            default:
                return "speaker";
        }
    }

    private String labelOf(AudioDeviceInfo d, int t) {
        switch (t) {
            case AudioDeviceInfo.TYPE_BUILTIN_SPEAKER:
                return "Phone speaker";
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
                return "Wired headphones";
            case AudioDeviceInfo.TYPE_HDMI:
                return "HDMI";
            default:
                break;
        }
        // Bluetooth or USB: show the device's own name when Android gives one.
        CharSequence product = d.getProductName();
        String name = product == null ? "" : product.toString().trim();
        if (name.isEmpty() || name.equalsIgnoreCase(Build.MODEL)) {
            String kind = typeOf(t);
            return kind.equals("bluetooth") ? "Bluetooth device" : kind.equals("usb") ? "USB audio" : "Phone speaker";
        }
        return name.length() > 48 ? name.substring(0, 48) : name;
    }

    // ---------- the songs on this phone ----------

    private String musicAlias() {
        return Build.VERSION.SDK_INT >= 33 ? "music" : "musicOld";
    }

    private JSObject musicState() {
        JSObject r = new JSObject();
        PermissionState s = getPermissionState(musicAlias());
        r.put("state", s == null ? "prompt" : s.toString());
        return r;
    }

    /** -> { state: granted | denied | prompt | prompt-with-rationale } */
    @PluginMethod
    public void musicAccess(PluginCall call) {
        call.resolve(musicState());
    }

    /** Shows Android's "Allow Mantify to access music and audio?" question. -> { state } */
    @PluginMethod
    public void requestMusicAccess(PluginCall call) {
        if (getPermissionState(musicAlias()) == PermissionState.GRANTED) {
            call.resolve(musicState());
            return;
        }
        requestPermissionForAlias(musicAlias(), call, "musicPermissionDone");
    }

    @PermissionCallback
    private void musicPermissionDone(PluginCall call) {
        call.resolve(musicState());
    }

    /**
     * Opens a web page in the phone's browser: "Continue with Google" (Google doesn't allow its login
     * page inside apps). After logging in, the browser sends the phone back to Mantify through
     * com.mantify.app://login-callback (AndroidManifest.xml).
     */
    @PluginMethod
    public void openBrowser(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Only https pages can be opened.");
            return;
        }
        try {
            android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_VIEW, Uri.parse(url));
            i.addCategory(android.content.Intent.CATEGORY_BROWSABLE);
            i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("No web browser was found on this phone.");
        }
    }

    /** Opens Mantify's page in Android's settings (after "Don't allow" the question can't be shown again). */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            android.content.Intent i = new android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            i.setData(Uri.fromParts("package", getContext().getPackageName(), null));
            i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open the settings.");
        }
    }

    /** -> { songs: [{ id, title, artist, album, albumId, duration, added, modified, name, folder, track, year }] } */
    @PluginMethod
    public void listMusic(PluginCall call) {
        if (!LocalMusic.allowed(getContext())) {
            call.reject("Allow Mantify to use your music first.", "NO_ACCESS");
            return;
        }
        new Thread(() -> {
            try {
                JSObject r = new JSObject();
                r.put("songs", LocalMusic.list(getContext()));
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Could not read the songs on this phone: " + e.getMessage());
            }
        }, "mantify-music-scan").start();
    }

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
