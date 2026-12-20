package com.mantify.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

/**
 * Keeps Mantify playing while the phone is locked or another app is open, and shows the song in
 * the notification shade and on the lock screen with play/pause, next, previous and a seek bar.
 *
 * The music itself plays in the app's web view; this service only mirrors what the player is doing
 * (MediaPlugin sends every change) and passes the buttons pressed here back to the player.
 */
public class PlaybackService extends Service {

    static final String CHANNEL_ID = "playback";
    static final int NOTIFICATION_ID = 7;

    static final String ACTION_PLAY = "com.mantify.app.action.PLAY";
    static final String ACTION_PAUSE = "com.mantify.app.action.PAUSE";
    static final String ACTION_NEXT = "com.mantify.app.action.NEXT";
    static final String ACTION_PREV = "com.mantify.app.action.PREV";
    static final String ACTION_DISMISS = "com.mantify.app.action.DISMISS";

    /** What the player is doing now. Written by MediaPlugin, read here (always on the main thread). */
    static final class State {
        String title = "";
        String artist = "";
        String album = "";
        Bitmap art;
        boolean playing;
        long positionMs;
        long durationMs;
        float speed = 1f;
        boolean canPrev = true;
        boolean canNext = true;
        long updatedAt = SystemClock.elapsedRealtime();
    }

    static final State state = new State();
    private static PlaybackService instance;
    private static final Handler main = new Handler(Looper.getMainLooper());

    private MediaSession session;
    private NotificationManager notifications;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private boolean foreground;
    private boolean noisyRegistered;

    // Headphones unplugged or Bluetooth disconnected: pause instead of playing out loud.
    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                MediaPlugin.emit("pause", null);
            }
        }
    };

    // ---------- called by MediaPlugin ----------

    /** Shows the latest state: starts the service when music starts, updates it after that. */
    static void sync(Context context) {
        main.post(() -> {
            if (instance != null) {
                instance.apply();
            } else if (state.playing) {
                try {
                    context.startForegroundService(new Intent(context, PlaybackService.class));
                } catch (Exception e) {
                    // Not allowed right now (app in the background on Android 12+); the next update retries.
                }
            }
        });
    }

    /** Nothing to play any more: remove the notification and stop. */
    static void shutdown() {
        main.post(() -> {
            if (instance != null) {
                instance.stopEverything();
            }
        });
    }

    // ---------- service ----------

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        notifications = getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, getString(R.string.playback_channel), NotificationManager.IMPORTANCE_LOW);
        channel.setDescription(getString(R.string.playback_channel_description));
        channel.setShowBadge(false);
        channel.setSound(null, null);
        channel.enableVibration(false);
        notifications.createNotificationChannel(channel);

        session = new MediaSession(this, "Mantify");
        session.setCallback(
            new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    MediaPlugin.emit("play", null);
                }

                @Override
                public void onPause() {
                    MediaPlugin.emit("pause", null);
                }

                @Override
                public void onStop() {
                    MediaPlugin.emit("pause", null);
                }

                @Override
                public void onSkipToNext() {
                    MediaPlugin.emit("next", null);
                }

                @Override
                public void onSkipToPrevious() {
                    MediaPlugin.emit("prev", null);
                }

                @Override
                public void onSeekTo(long pos) {
                    MediaPlugin.emit("seekto", pos / 1000.0);
                }
            }
        );
        session.setSessionActivity(openAppIntent());
        session.setActive(true);

        PowerManager pm = getSystemService(PowerManager.class);
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mantify:playback");
        wakeLock.setReferenceCounted(false);
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null) {
            wifiLock = createWifiLock(wm);
            wifiLock.setReferenceCounted(false);
        }
    }

    @SuppressWarnings("deprecation")
    private static WifiManager.WifiLock createWifiLock(WifiManager wm) {
        // Keeps Wi-Fi awake with the screen off, so the next songs keep loading.
        return wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "mantify:streaming");
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;

        if (action == null) {
            // Started by sync() with startForegroundService(): Android expects startForeground() right away.
            goForeground(buildNotification());
        } else if (!MediaPlugin.isAlive()) {
            // A notification button, but the app was closed, so its player is gone: nothing to control.
            stopEverything();
            return START_NOT_STICKY;
        }
        if (ACTION_PLAY.equals(action)) MediaPlugin.emit("play", null);
        else if (ACTION_PAUSE.equals(action)) MediaPlugin.emit("pause", null);
        else if (ACTION_NEXT.equals(action)) MediaPlugin.emit("next", null);
        else if (ACTION_PREV.equals(action)) MediaPlugin.emit("prev", null);
        else if (ACTION_DISMISS.equals(action)) {
            if (!state.playing) stopEverything();
            return START_NOT_STICKY;
        }
        apply();
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Swiped away from recent apps: the player went with it.
        stopEverything();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        releaseLocks();
        setNoisyReceiver(false);
        if (session != null) {
            session.setActive(false);
            session.release();
        }
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // ---------- showing the state ----------

    private void apply() {
        MediaMetadata.Builder meta = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, state.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, state.artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, state.album);
        if (state.durationMs > 0) meta.putLong(MediaMetadata.METADATA_KEY_DURATION, state.durationMs);
        if (state.art != null) meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, state.art);
        session.setMetadata(meta.build());

        long actions =
            PlaybackState.ACTION_PLAY |
            PlaybackState.ACTION_PAUSE |
            PlaybackState.ACTION_PLAY_PAUSE |
            PlaybackState.ACTION_SEEK_TO |
            PlaybackState.ACTION_STOP;
        if (state.canPrev) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
        if (state.canNext) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
        session.setPlaybackState(
            new PlaybackState.Builder()
                .setActions(actions)
                .setState(
                    state.playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                    state.positionMs,
                    state.playing ? state.speed : 0f,
                    state.updatedAt
                )
                .build()
        );

        Notification n = buildNotification();
        if (state.playing) {
            goForeground(n);
            acquireLocks();
            setNoisyReceiver(true);
        } else {
            if (foreground) {
                // Paused: the notification stays but can now be swiped away.
                stopForeground(STOP_FOREGROUND_DETACH);
                foreground = false;
            }
            notifications.notify(NOTIFICATION_ID, n);
            releaseLocks();
            setNoisyReceiver(false);
        }
    }

    private void goForeground(Notification n) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, n);
            }
            foreground = true;
        } catch (Exception e) {
            // Android refused (e.g. started from the background): show the notification anyway.
            notifications.notify(NOTIFICATION_ID, n);
        }
    }

    private Notification buildNotification() {
        Notification.Builder b = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_mantify)
            .setContentTitle(state.title.isEmpty() ? getString(R.string.app_name) : state.title)
            .setContentText(state.artist)
            .setLargeIcon(state.art)
            .setContentIntent(openAppIntent())
            .setDeleteIntent(serviceIntent(ACTION_DISMISS, 4))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setOngoing(state.playing)
            .setShowWhen(false)
            .setOnlyAlertOnce(true);

        b.addAction(action(R.drawable.ic_notif_prev, R.string.action_previous, ACTION_PREV, 0));
        if (state.playing) b.addAction(action(R.drawable.ic_notif_pause, R.string.action_pause, ACTION_PAUSE, 1));
        else b.addAction(action(R.drawable.ic_notif_play, R.string.action_play, ACTION_PLAY, 1));
        b.addAction(action(R.drawable.ic_notif_next, R.string.action_next, ACTION_NEXT, 2));

        b.setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
        return b.build();
    }

    private Notification.Action action(int icon, int label, String action, int requestCode) {
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), getString(label), serviceIntent(action, requestCode)).build();
    }

    private PendingIntent serviceIntent(String action, int requestCode) {
        Intent i = new Intent(this, PlaybackService.class).setAction(action);
        return PendingIntent.getService(this, requestCode, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private PendingIntent openAppIntent() {
        Intent i = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, 10, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // ---------- helpers ----------

    @SuppressLint("WakelockTimeout")
    private void acquireLocks() {
        if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire();
        if (wifiLock != null && !wifiLock.isHeld()) wifiLock.acquire();
    }

    private void releaseLocks() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
    }

    private void setNoisyReceiver(boolean on) {
        if (on == noisyRegistered) return;
        if (on) {
            IntentFilter f = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            // A protected broadcast that only Android itself can send.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) registerReceiver(noisyReceiver, f, Context.RECEIVER_EXPORTED);
            else registerReceiver(noisyReceiver, f);
        } else {
            unregisterReceiver(noisyReceiver);
        }
        noisyRegistered = on;
    }

    private void stopEverything() {
        releaseLocks();
        setNoisyReceiver(false);
        stopForeground(STOP_FOREGROUND_REMOVE);
        foreground = false;
        notifications.cancel(NOTIFICATION_ID);
        stopSelf();
    }
}
