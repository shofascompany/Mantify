package com.mantify.app;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * New versions of Mantify: finds the newest one on the repo's Releases page, downloads it straight into
 * Android's installer and has it installed over this one. Android itself refuses a file that isn't
 * Mantify, isn't signed with the same key or didn't arrive whole. Android 12 and newer can update an app that
 * updates itself without a question; older ones (and sometimes newer ones) show "Do you want to update?".
 */
@CapacitorPlugin(name = "MantifyUpdate")
public class UpdatePlugin extends Plugin {

    private static final String RELEASES = "https://github.com/shofascompany/Mantify/releases/";

    private static volatile UpdatePlugin current;

    private PluginCall installing; // the page's install() that is going on
    private boolean askedAccess; // Android's "allow from this source" screen is open
    private Intent question; // Android's "Do you want to update?", to show when Mantify is in front
    private boolean inFront = true;

    @Override
    public void load() {
        current = this;
        // Half-finished downloads of an earlier time.
        try {
            PackageInstaller installer = installer();
            for (PackageInstaller.SessionInfo s : installer.getMySessions()) installer.abandonSession(s.getSessionId());
        } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        if (current == this) current = null;
    }

    @Override
    protected void handleOnPause() {
        inFront = false;
    }

    @Override
    protected void handleOnResume() {
        inFront = true;
        if (askedAccess) {
            askedAccess = false;
            if (getContext().getPackageManager().canRequestPackageInstalls()) download();
            else fail("To update, allow Mantify to install apps.", null);
        } else if (question != null) {
            ask();
        }
    }

    private PackageInstaller installer() {
        return getContext().getPackageManager().getPackageInstaller();
    }

    /** -> { current, version, available } */
    @PluginMethod
    public void check(PluginCall call) {
        new Thread(() -> {
            try {
                PackageInfo me = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
                HttpURLConnection c = open(RELEASES + "latest");
                c.setInstanceFollowRedirects(false);
                String location = c.getHeaderField("Location");
                c.disconnect();
                int at = location == null ? -1 : location.indexOf("/tag/v");
                if (at < 0) throw new IOException("No version found.");
                String version = location.substring(at + 6).trim();
                JSObject r = new JSObject();
                r.put("current", me.versionName);
                r.put("version", version);
                r.put("available", newer(version, me.versionName));
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Couldn't look for a new version.");
            }
        }).start();
    }

    /** Is version a (like 1.0.17) newer than b? Anything that isn't a version of a GitHub build is not. */
    static boolean newer(String a, String b) {
        String form = "\\d{1,9}\\.\\d{1,9}\\.\\d{1,9}";
        if (a == null || b == null || !a.matches(form) || !b.matches(form)) return false;
        String[] x = a.split("\\.");
        String[] y = b.split("\\.");
        for (int i = 0; i < 3; i++) {
            int d = Integer.parseInt(x[i]) - Integer.parseInt(y[i]);
            if (d != 0) return d > 0;
        }
        return false;
    }

    /** { version }. Tells "progress" { value: 0..1 } and "installing". Rejects when it didn't happen (code CANCELLED: you said no). */
    @PluginMethod
    public void install(PluginCall call) {
        String version = call.getString("version", "");
        if (version == null || !version.matches("\\d{1,9}\\.\\d{1,9}\\.\\d{1,9}")) {
            call.reject("Not a version.");
            return;
        }
        getBridge()
            .executeOnMainThread(() -> {
                if (installing != null) {
                    call.reject("The update is going on already.");
                    return;
                }
                installing = call;
                if (getContext().getPackageManager().canRequestPackageInstalls()) {
                    download();
                    return;
                }
                // The first time: Android's switch "Allow from this source". It goes on when you come back.
                try {
                    getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName())));
                    askedAccess = true;
                } catch (Exception e) {
                    fail("This phone doesn't let Mantify update itself.", null);
                }
            });
    }

    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        return c;
    }

    private void download() {
        final PluginCall call = installing;
        if (call == null) return;
        final String version = call.getString("version");
        new Thread(() -> {
            PackageInstaller installer = installer();
            int id = -1;
            HttpURLConnection c = null;
            try {
                c = open(RELEASES + "download/v" + version + "/Mantify.apk");
                if (c.getResponseCode() != 200) throw new IOException("Answer " + c.getResponseCode());
                long size = c.getContentLengthLong();

                PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                p.setAppPackageName(getContext().getPackageName());
                if (size > 0) p.setSize(size);
                if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                id = installer.createSession(p);
                try (PackageInstaller.Session session = installer.openSession(id)) {
                    try (InputStream in = c.getInputStream(); OutputStream out = session.openWrite("Mantify.apk", 0, size > 0 ? size : -1)) {
                        byte[] piece = new byte[1 << 16];
                        long done = 0;
                        int told = -1;
                        for (int n; (n = in.read(piece)) > 0;) {
                            out.write(piece, 0, n);
                            done += n;
                            int percent = size > 0 ? (int) (done * 100 / size) : 0;
                            if (percent == told) continue;
                            told = percent;
                            JSObject o = new JSObject();
                            o.put("value", percent / 100.0);
                            notifyListeners("progress", o);
                        }
                        if (size > 0 && done != size) throw new IOException("It stopped halfway.");
                        session.fsync(out);
                    }
                    notifyListeners("installing", new JSObject());
                    // (Android fills in how it went, so it has to be allowed to change this intent)
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    session.commit(PendingIntent.getBroadcast(getContext(), id, new Intent(getContext(), Result.class), flags).getIntentSender());
                }
            } catch (Exception e) {
                if (c != null) c.disconnect();
                try {
                    if (id >= 0) installer.abandonSession(id);
                } catch (Exception ignored) {}
                getBridge().executeOnMainThread(() -> fail("The update couldn't be downloaded. Check your connection and free space, and try again.", null));
            }
        }).start();
    }

    private void ask() {
        Intent q = question;
        question = null;
        try {
            getActivity().startActivity(q);
        } catch (Exception e) {
            fail("Android didn't open its update screen. Try again.", null);
        }
    }

    private void fail(String why, String code) {
        PluginCall call = installing;
        installing = null;
        question = null;
        if (call != null) call.reject(why, code);
    }

    /** What Android says about the update. (When it worked, it has closed the app: there is nobody to tell.) */
    public static class Result extends BroadcastReceiver {

        @Override
        @SuppressWarnings("deprecation")
        public void onReceive(Context context, Intent intent) {
            UpdatePlugin p = current;
            if (p == null) return;
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                p.question = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                if (p.question == null) p.fail("Android didn't open its update screen. Try again.", null);
                else if (p.inFront) p.ask();
            } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                p.fail("Cancelled.", "CANCELLED");
            } else if (status == PackageInstaller.STATUS_FAILURE_STORAGE) {
                p.fail("There isn't enough free space for the update.", null);
            } else if (status != PackageInstaller.STATUS_SUCCESS) {
                p.fail("Android couldn't install the update. Try again.", null);
            }
        }
    }
}
