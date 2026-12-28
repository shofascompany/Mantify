package com.mantify.app;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.SystemClock;
import android.util.Base64;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/**
 * The player's link to PlaybackService: the app sends what is playing (title, artist, cover,
 * playing or paused, position), and gets back the buttons pressed in the notification, on the lock
 * screen, on headphones or on a Bluetooth device ("action" events).
 */
@CapacitorPlugin(name = "MantifyMedia")
public class MediaPlugin extends Plugin {

    private static volatile MediaPlugin current;

    @Override
    public void load() {
        current = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (current == this) current = null;
        PlaybackService.shutdown();
    }

    static boolean isAlive() {
        return current != null;
    }

    /** Sends a button press to the player. */
    static void emit(String action, Double position) {
        MediaPlugin p = current;
        if (p == null) return;
        JSObject data = new JSObject();
        data.put("action", action);
        if (position != null) data.put("position", position);
        p.notifyListeners("action", data);
    }

    /**
     * { title, artist, album, artwork?, playing, position, duration, speed, canPrev, canNext }
     * position and duration are in seconds. artwork is a data: URL (JPEG/PNG) and is only sent when the
     * song changes; leave it out to keep the current picture, or send null to remove it.
     */
    @PluginMethod
    public void update(PluginCall call) {
        JSONObject d = call.getData();
        Bitmap art = null;
        boolean newArt = d.has("artwork");
        if (newArt) art = decodeArtwork(d.optString("artwork", ""));
        final Bitmap picture = art;

        getBridge()
            .executeOnMainThread(() -> {
                PlaybackService.State s = PlaybackService.state;
                s.title = d.optString("title", "");
                s.artist = d.optString("artist", "");
                s.album = d.optString("album", "");
                if (newArt) s.art = picture;
                s.playing = d.optBoolean("playing", false);
                s.positionMs = Math.max(0, Math.round(d.optDouble("position", 0) * 1000));
                double duration = d.optDouble("duration", 0);
                s.durationMs = Double.isFinite(duration) && duration > 0 ? Math.round(duration * 1000) : 0;
                double speed = d.optDouble("speed", 1);
                s.speed = Double.isFinite(speed) && speed > 0 ? (float) speed : 1f;
                s.canPrev = d.optBoolean("canPrev", true);
                s.canNext = d.optBoolean("canNext", true);
                s.updatedAt = SystemClock.elapsedRealtime();
                PlaybackService.sync(getContext());
            });
        call.resolve();
    }

    /** Nothing is loaded any more: removes the notification. */
    @PluginMethod
    public void stop(PluginCall call) {
        PlaybackService.state.playing = false;
        PlaybackService.shutdown();
        call.resolve();
    }

    /** { on }: the screen lies on its side, stays on, and has no system bars (the DJ page), or is as it was. */
    @PluginMethod
    public void sideways(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getBridge()
            .executeOnMainThread(() -> {
                Activity activity = getActivity();
                if (activity == null) return;
                activity.setRequestedOrientation(on ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
                WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(activity.getWindow(), activity.getWindow().getDecorView());
                if (on) {
                    bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    bars.hide(WindowInsetsCompat.Type.systemBars());
                    activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    bars.show(WindowInsetsCompat.Type.systemBars());
                    activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        call.resolve();
    }

    private static Bitmap decodeArtwork(String dataUrl) {
        if (dataUrl == null || dataUrl.isEmpty() || dataUrl.equals("null")) return null;
        try {
            int comma = dataUrl.indexOf(',');
            byte[] bytes = Base64.decode(comma >= 0 ? dataUrl.substring(comma + 1) : dataUrl, Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Exception e) {
            return null;
        }
    }
}
