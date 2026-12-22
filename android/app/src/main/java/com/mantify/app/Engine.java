package com.mantify.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import com.yausername.ffmpeg.FFmpeg;
import com.yausername.youtubedl_android.YoutubeDL;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

/**
 * Mantify's engine on the phone: yt-dlp (with Python and QuickJS) and ffmpeg, the same programs the
 * Mantify server runs on a computer (server/tools.js, server/convert.js, server/index.js). It finds the
 * playable link of a song or video and turns songs into 320 kbps MP3s; EngineRoutes answers the app's
 * requests with it.
 *
 * The youtubedl-android library brings the programs and unpacks them once; the engine then starts them
 * itself, so that, like the server, it can try the quick way first (no JavaScript check, a few seconds)
 * and only solve the site's JavaScript check with QuickJS when the quick way is refused.
 */
final class Engine {

    static final String AUDIO_FORMAT = "ba[ext=m4a][protocol^=http]/ba[protocol^=http]/ba";
    // Format 18: 360p MP4 with picture and sound in one file, plays and seeks anywhere.
    static final String VIDEO_FORMAT = "18/b[ext=mp4][height<=480][protocol^=http]/b[protocol^=http]/b";
    static final Pattern ID_RE = Pattern.compile("^[A-Za-z0-9_-]{11}$");

    private static Engine instance;

    static synchronized Engine get(Context context) {
        if (instance == null) instance = new Engine(context.getApplicationContext());
        return instance;
    }

    final Context app;
    final File work; // converted songs (kept 30 minutes)
    private final File ytCache;
    private final SharedPreferences prefs;
    final ExecutorService background;
    final ScheduledExecutorService timers;

    // Counted down when setting up has finished (well or not); a new one for each try.
    private volatile CountDownLatch ready = new CountDownLatch(1);
    private volatile String initError;
    private volatile long failedAt;
    private static final long RETRY_AFTER_MS = 15000;
    private volatile String version = "";
    private boolean started;
    private EngineServer server;

    private File python;
    private File ytdlp;
    private File ffmpeg;
    private File quickJs;
    private final Map<String, String> env = new HashMap<>();

    // Programs share this lock; replacing yt-dlp with a newer one takes it alone.
    private final ReentrantReadWriteLock toolLock = new ReentrantReadWriteLock();
    // Songs looked up ahead of time share a few places (more on a faster phone), so the next songs are
    // ready before you reach them; a song someone is waiting for skips the queue and runs at once.
    final Semaphore lookAhead = new Semaphore(Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors() - 2)), true);
    final Semaphore converting = new Semaphore(1, true);
    private final Map<String, Process> running = new ConcurrentHashMap<>();
    private volatile long quickPausedUntil;

    final Resolver audio = new Resolver(AUDIO_FORMAT, false);
    final Resolver video = new Resolver(VIDEO_FORMAT, true);

    private Engine(Context app) {
        this.app = app;
        this.prefs = app.getSharedPreferences("mantify-engine", Context.MODE_PRIVATE);
        this.work = new File(app.getCacheDir(), "mantify-engine");
        this.ytCache = new File(app.getCacheDir(), "yt-dlp-cache");
        AtomicInteger n = new AtomicInteger();
        background = Executors.newCachedThreadPool((r) -> {
            Thread t = new Thread(r, "mantify-engine-" + n.incrementAndGet());
            t.setDaemon(true);
            return t;
        });
        timers = Executors.newSingleThreadScheduledExecutor((r) -> {
            Thread t = new Thread(r, "mantify-engine-timer");
            t.setDaemon(true);
            return t;
        });
    }

    /** Starts the engine's web server (if needed) and, in the background, the programs. */
    synchronized EngineServer server() throws IOException {
        if (server == null) {
            server = new EngineServer(prefs.getInt("port", 0), new EngineRoutes(this));
            prefs.edit().putInt("port", server.port()).apply();
        }
        if (!started) {
            started = true;
            setUp();
        } else {
            retryIfFailed();
        }
        return server;
    }

    // ---------- setting up ----------

    private synchronized void setUp() {
        CountDownLatch latch = new CountDownLatch(1);
        ready = latch; // before clearing the error: awaitReady relies on this order
        initError = null;
        background.execute(() -> init(latch));
    }

    /** Setting up failed (no space left, an interrupted unpacking...): try again, at most every 15 s. */
    private synchronized void retryIfFailed() {
        if (initError != null && ready.getCount() == 0 && System.currentTimeMillis() - failedAt > RETRY_AFTER_MS) setUp();
    }

    /** What went wrong, for the error message: the first cause that says something, else its kind. */
    static String describe(Throwable t) {
        for (Throwable c = t; c != null; c = c.getCause() == c ? null : c.getCause()) {
            String m = c.getMessage();
            if (m != null && !m.trim().isEmpty() && !m.equals("failed to initialize")) return m.trim();
        }
        Throwable root = t;
        while (root.getCause() != null && root.getCause() != root) root = root.getCause();
        return root.getClass().getSimpleName();
    }

    private void init(CountDownLatch latch) {
        try {
            deleteTree(work);
            //noinspection ResultOfMethodCallIgnored
            work.mkdirs();
            //noinspection ResultOfMethodCallIgnored
            ytCache.mkdirs();
            // Unpacks Python, yt-dlp and ffmpeg the first time (and after an app update).
            YoutubeDL.getInstance().init(app);
            FFmpeg.getInstance().init(app);
            File bin = new File(app.getApplicationInfo().nativeLibraryDir);
            File base = new File(app.getNoBackupFilesDir(), "youtubedl-android");
            File packages = new File(base, "packages");
            python = new File(bin, "libpython.so");
            ffmpeg = new File(bin, "libffmpeg.so");
            quickJs = new File(bin, "libqjs.so");
            ytdlp = new File(new File(base, "yt-dlp"), "yt-dlp");
            String pythonDir = new File(packages, "python").getAbsolutePath();
            env.put("LD_LIBRARY_PATH", pythonDir + "/usr/lib:" + new File(packages, "ffmpeg").getAbsolutePath() + "/usr/lib:" + new File(packages, "aria2c").getAbsolutePath() + "/usr/lib");
            env.put("SSL_CERT_FILE", pythonDir + "/usr/etc/tls/cert.pem");
            env.put("PATH", System.getenv("PATH") + ":" + bin.getAbsolutePath());
            env.put("PYTHONHOME", pythonDir + "/usr");
            env.put("HOME", pythonDir + "/usr");
            env.put("TMPDIR", app.getCacheDir().getAbsolutePath());
            if (!python.exists() || !ytdlp.exists() || !ffmpeg.exists()) throw new IOException("its programs are missing");
            Run v = exec(Arrays.asList(python.getAbsolutePath(), ytdlp.getAbsolutePath(), "--version"), 60000, null, null, null);
            if (v.code != 0) throw new IOException(lastError(v.err).isEmpty() ? "yt-dlp would not start" : lastError(v.err));
            version = v.out.trim();
        } catch (Throwable t) {
            failedAt = System.currentTimeMillis();
            initError = "Mantify's engine could not be set up on this phone (" + describe(t) + "). Close Mantify and open it again.";
        } finally {
            latch.countDown();
        }
        if (initError == null) {
            try {
                updateIfStale();
            } catch (Throwable ignored) {}
        }
    }

    boolean isReady() {
        return ready.getCount() == 0 && initError == null;
    }

    String initError() {
        return initError;
    }

    String version() {
        return version;
    }

    private void awaitReady() throws EngineException, InterruptedException {
        retryIfFailed();
        long until = System.currentTimeMillis() + 5 * 60 * 1000;
        while (true) {
            CountDownLatch latch = ready;
            if (!latch.await(Math.max(0, until - System.currentTimeMillis()), TimeUnit.MILLISECONDS))
                throw new EngineException("Mantify's engine is still setting up. Try again in a moment.");
            String error = initError;
            if (latch != ready) continue; // a new try started meanwhile: wait for that one
            if (error != null) throw new EngineException(error);
            return;
        }
    }

    // YouTube changes often, so keep yt-dlp fresh (at most once every 2 days), like the server does.
    private void updateIfStale() throws Exception {
        long now = System.currentTimeMillis();
        if (now - prefs.getLong("ytdlpChecked", 0) < 2L * 24 * 3600 * 1000) return;
        prefs.edit().putLong("ytdlpChecked", now).apply();
        HttpURLConnection c = (HttpURLConnection) new URL("https://github.com/yt-dlp/yt-dlp/releases/latest").openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(15000);
        c.setReadTimeout(15000);
        String location = c.getHeaderField("Location");
        c.disconnect();
        int at = location == null ? -1 : location.indexOf("/tag/");
        if (at < 0) return;
        String tag = location.substring(at + 5).trim();
        if (!tag.matches("[\\d.]+") || !newer(tag, version)) return;
        File tmp = new File(ytdlp.getParentFile(), "yt-dlp.new");
        download("https://github.com/yt-dlp/yt-dlp/releases/download/" + tag + "/yt-dlp", tmp);
        Run v = exec(Arrays.asList(python.getAbsolutePath(), tmp.getAbsolutePath(), "--version"), 60000, null, null, null);
        if (v.code != 0 || !v.out.trim().equals(tag)) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            return;
        }
        toolLock.writeLock().lock();
        try {
            if (tmp.renameTo(ytdlp)) version = tag;
        } finally {
            toolLock.writeLock().unlock();
        }
    }

    private static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = String.valueOf(b).split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            long p = i < x.length ? parseLong(x[i]) : 0, q = i < y.length ? parseLong(y[i]) : 0;
            if (p != q) return p > q;
        }
        return false;
    }

    private static long parseLong(String s) {
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    // ---------- running the programs ----------

    interface Lines {
        void line(String line);
    }

    static final class Run {
        int code;
        String out = "";
        String err = "";
    }

    /** Runs yt-dlp. js: also let it solve the site's JavaScript check (slower; needed for some songs). */
    Run ytdlp(List<String> args, boolean js, long timeoutMs, String jobId, Lines onOut, Lines onErr) throws EngineException, InterruptedException {
        awaitReady();
        List<String> cmd = new ArrayList<>(Arrays.asList(python.getAbsolutePath(), ytdlp.getAbsolutePath(), "--no-warnings", "--cache-dir", ytCache.getAbsolutePath(), "--ffmpeg-location", ffmpeg.getAbsolutePath()));
        if (js) cmd.addAll(Arrays.asList("--js-runtimes", "quickjs:" + quickJs.getAbsolutePath()));
        cmd.addAll(args);
        toolLock.readLock().lock();
        try {
            return exec(cmd, timeoutMs, jobId, onOut, onErr);
        } finally {
            toolLock.readLock().unlock();
        }
    }

    Run ffmpeg(List<String> args, long timeoutMs, String jobId, Lines onOut) throws EngineException, InterruptedException {
        awaitReady();
        List<String> cmd = new ArrayList<>();
        cmd.add(ffmpeg.getAbsolutePath());
        cmd.addAll(args);
        return exec(cmd, timeoutMs, jobId, onOut, null);
    }

    /** Runs the quick way first; the full way (JavaScript check) only if the quick way is refused. */
    Run ytdlpFast(List<String> args, long timeoutMs, String jobId) throws EngineException, InterruptedException {
        if (!quickAllowed()) return check(ytdlp(args, true, timeoutMs, jobId, null, null));
        try {
            return check(ytdlp(args, false, Math.min(timeoutMs, 60000), jobId, null, null));
        } catch (EngineException e) {
            if (finalError(e.getMessage())) throw e;
            quickFailed(e.getMessage());
            return check(ytdlp(args, true, timeoutMs, jobId, null, null));
        }
    }

    static Run check(Run r) throws EngineException {
        if (r.code != 0) {
            String e = lastError(r.err);
            throw new EngineException(e.isEmpty() ? "The music service did not answer (" + r.code + ")." : e);
        }
        return r;
    }

    private Run exec(List<String> cmd, long timeoutMs, String jobId, Lines onOut, Lines onErr) throws EngineException, InterruptedException {
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.environment().putAll(env);
        Process p;
        try {
            p = pb.start();
        } catch (IOException e) {
            throw new EngineException("Mantify's engine could not start a program (" + e.getMessage() + ").");
        }
        if (jobId != null) running.put(jobId, p);
        StringBuffer out = new StringBuffer();
        StringBuffer err = new StringBuffer();
        Thread a = pump(p.getInputStream(), out, onOut);
        Thread b = pump(p.getErrorStream(), err, onErr);
        try {
            if (!p.waitFor(timeoutMs, TimeUnit.MILLISECONDS)) {
                p.destroyForcibly();
                throw new EngineException("The music service took too long to answer. Please try again.");
            }
            a.join(5000);
            b.join(5000);
        } catch (InterruptedException e) {
            p.destroyForcibly();
            throw e;
        } finally {
            if (jobId != null) running.remove(jobId, p);
        }
        Run r = new Run();
        r.code = p.exitValue();
        r.out = out.toString();
        r.err = err.toString();
        return r;
    }

    private Thread pump(InputStream in, StringBuffer into, Lines onLine) {
        Thread t = new Thread(() -> {
            try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                for (String line; (line = r.readLine()) != null; ) {
                    into.append(line).append('\n');
                    if (onLine != null) onLine.line(line);
                }
            } catch (IOException ignored) {}
        }, "mantify-engine-pipe");
        t.setDaemon(true);
        t.start();
        return t;
    }

    /** Stops the programs of a job (the app cancelled a download). */
    void cancel(String jobId) {
        Process p = running.remove(jobId);
        if (p != null) p.destroyForcibly();
    }

    // ---------- the quick way and the site's bot check ----------

    static boolean isBotCheck(String m) {
        return m != null && Pattern.compile("confirm you.?re not a bot|sign in to confirm", Pattern.CASE_INSENSITIVE).matcher(m).find();
    }

    /** Errors where trying again the slow way cannot help. */
    static boolean finalError(String m) {
        return m != null && Pattern.compile("\\bprivate\\b|video unavailable|has been removed|copyright|not available in your country|does not pass filter|is_live", Pattern.CASE_INSENSITIVE).matcher(m).find();
    }

    boolean quickAllowed() {
        return System.currentTimeMillis() >= quickPausedUntil;
    }

    // When the quick way is answered with the bot check, it is for a while: go the full way for 15 minutes.
    void quickFailed(String message) {
        if (isBotCheck(message)) quickPausedUntil = System.currentTimeMillis() + 15 * 60 * 1000;
    }

    static String lastError(String text) {
        String last = "";
        for (String l : String.valueOf(text).split("\\r?\\n")) if (l.startsWith("ERROR:")) last = l.replaceFirst("^ERROR:\\s*", "");
        return last;
    }

    static String friendlyError(String message) {
        String m = message == null ? "" : message;
        if (isBotCheck(m)) return "The music service is checking this phone. Wait a few minutes and try again.";
        if (Pattern.compile("age", Pattern.CASE_INSENSITIVE).matcher(m).find() && Pattern.compile("sign in|restricted", Pattern.CASE_INSENSITIVE).matcher(m).find())
            return "This song is age-restricted, so it can't be played here.";
        if (Pattern.compile("\\bprivate\\b", Pattern.CASE_INSENSITIVE).matcher(m).find()) return "This song is private.";
        if (Pattern.compile("video unavailable|not available", Pattern.CASE_INSENSITIVE).matcher(m).find()) return "This song is unavailable.";
        if (Pattern.compile("getaddrinfo|network|timed out|connection|resolve host", Pattern.CASE_INSENSITIVE).matcher(m).find())
            return "Network problem: check your internet connection and try again.";
        String out = m.replaceFirst("^\\[[^\\]]+\\]\\s*[\\w-]+:\\s*", "").replaceAll("(?i)youtube music|youtube", "the music service");
        return out.isEmpty() ? "Something went wrong." : out;
    }

    static String watchUrl(String id) {
        return "https://www.youtube.com/watch?v=" + id;
    }

    // ---------- playable links ----------

    static final class Stream {
        final String url;
        final Map<String, String> headers;
        final String type;
        final boolean http;
        final long expires;

        Stream(String url, Map<String, String> headers, String type, boolean http, long expires) {
            this.url = url;
            this.headers = headers;
            this.type = type;
            this.http = http;
            this.expires = expires;
        }
    }

    /**
     * Finds a song's (or video's) direct media link once and keeps it until it expires, like the server's
     * makeResolver. A link the media server refused makes that song go the full way from then on.
     */
    final class Resolver {
        private final String format;
        private final boolean isVideo;
        private final Map<String, Stream> cache = Collections.synchronizedMap(new LinkedHashMap<String, Stream>(64, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Stream> e) {
                return size() > 300;
            }
        });
        private final Map<String, CompletableFuture<Stream>> pending = new ConcurrentHashMap<>();
        private final Set<String> needsFull = Collections.newSetFromMap(new ConcurrentHashMap<>());
        private final Set<String> promoted = ConcurrentHashMap.newKeySet();
        private volatile boolean restored;
        private java.util.concurrent.ScheduledFuture<?> saveTask;

        Resolver(String format, boolean isVideo) {
            this.format = format;
            this.isVideo = isVideo;
        }

        // The found links are kept on disk too, so songs looked up in an earlier session (or ahead of
        // time) start at once after the app is reopened, until the links expire. A stale link just gets
        // looked up again (relay re-resolves on refusal), so this is always safe.
        private File store() {
            return new File(app.getCacheDir(), isVideo ? "mantify-streams-v.json" : "mantify-streams-a.json");
        }

        private synchronized void restore() {
            if (restored) return;
            restored = true;
            try {
                File f = store();
                if (!f.exists()) return;
                byte[] bytes = java.nio.file.Files.readAllBytes(f.toPath());
                org.json.JSONArray arr = new org.json.JSONArray(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
                long now = System.currentTimeMillis();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.getJSONObject(i);
                    long expires = o.optLong("expires");
                    if (expires <= now) continue;
                    Map<String, String> headers = new HashMap<>();
                    JSONObject h = o.optJSONObject("headers");
                    if (h != null) for (Iterator<String> it = h.keys(); it.hasNext(); ) {
                        String k = it.next();
                        headers.put(k, h.optString(k));
                    }
                    cache.put(o.getString("id"), new Stream(o.getString("url"), headers, o.optString("type"), o.optBoolean("http", true), expires));
                }
            } catch (Exception ignored) {}
        }

        private void scheduleSave() {
            try {
                if (saveTask != null) saveTask.cancel(false);
                saveTask = timers.schedule(this::save, 3, java.util.concurrent.TimeUnit.SECONDS);
            } catch (Exception ignored) {}
        }

        private void save() {
            try {
                org.json.JSONArray arr = new org.json.JSONArray();
                long now = System.currentTimeMillis();
                synchronized (cache) {
                    for (Map.Entry<String, Stream> e : cache.entrySet()) {
                        Stream s = e.getValue();
                        if (s.expires <= now) continue;
                        JSONObject o = new JSONObject();
                        o.put("id", e.getKey());
                        o.put("url", s.url);
                        o.put("type", s.type);
                        o.put("http", s.http);
                        o.put("expires", s.expires);
                        o.put("headers", new JSONObject(s.headers));
                        arr.put(o);
                    }
                }
                File tmp = new File(store().getAbsolutePath() + ".tmp");
                try (java.io.FileOutputStream out = new java.io.FileOutputStream(tmp)) {
                    out.write(arr.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
                }
                //noinspection ResultOfMethodCallIgnored
                tmp.renameTo(store());
            } catch (Exception ignored) {}
        }

        /** urgent: someone is waiting to hear it now, so it skips the look-ahead queue and runs at once. */
        CompletableFuture<Stream> resolve(String id, boolean urgent) {
            restore();
            Stream s = cache.get(id);
            if (s != null && s.expires > System.currentTimeMillis()) return CompletableFuture.completedFuture(s);
            CompletableFuture<Stream> f = new CompletableFuture<>();
            CompletableFuture<Stream> waiting = pending.putIfAbsent(id, f);
            if (waiting != null) {
                // It's already being looked up ahead of time. If someone now wants it, run it at once
                // as well, so it doesn't sit behind the look-ahead queue.
                if (urgent && promoted.add(id)) runLookup(id, waiting, false);
                return waiting;
            }
            if (urgent) promoted.add(id);
            runLookup(id, f, !urgent);
            return f;
        }

        private void runLookup(String id, CompletableFuture<Stream> f, boolean gated) {
            background.execute(() -> {
                boolean slot = false;
                try {
                    if (gated) {
                        lookAhead.acquire();
                        slot = true;
                    }
                    if (!f.isDone()) f.complete(lookup(id)); // another, urgent, run may have finished it
                } catch (Throwable t) {
                    if (!f.isDone()) f.completeExceptionally(t);
                } finally {
                    if (slot) lookAhead.release();
                    pending.remove(id, f);
                    promoted.remove(id);
                }
            });
        }

        private Stream lookup(String id) throws Exception {
            // Videos (format 18) are only offered after the JavaScript check, so they skip the quick way.
            boolean quick = !isVideo && !needsFull.contains(id) && quickAllowed();
            Stream s;
            try {
                s = once(id, !quick);
            } catch (EngineException e) {
                if (!quick || finalError(e.getMessage())) throw e;
                quickFailed(e.getMessage());
                s = once(id, true);
            }
            cache.put(id, s);
            scheduleSave();
            return s;
        }

        private Stream once(String id, boolean js) throws Exception {
            Run r = check(ytdlp(Arrays.asList("-j", "--no-playlist", "-f", format, watchUrl(id)), js, 120000, null, null, null));
            String line = "";
            for (String l : r.out.split("\n")) if (l.trim().startsWith("{")) line = l.trim();
            if (line.isEmpty()) throw new EngineException("Nothing to play was found for this song.");
            return parse(new JSONObject(line));
        }

        /** Turns one yt-dlp -j JSON object into a Stream. */
        private Stream parse(JSONObject j) throws Exception {
            String url = j.optString("url", "");
            if (url.isEmpty()) throw new EngineException("Nothing to play was found for this song.");
            if (j.optBoolean("is_live")) throw new EngineException("Live streams cannot be played here.");
            Map<String, String> headers = new HashMap<>();
            JSONObject h = j.optJSONObject("http_headers");
            if (h != null) {
                for (Iterator<String> it = h.keys(); it.hasNext(); ) {
                    String k = it.next();
                    headers.put(k, h.optString(k));
                }
            }
            String ext = j.optString("ext", "");
            String type = isVideo
                ? ("webm".equals(ext) ? "video/webm" : "video/mp4")
                : ("m4a".equals(ext) || j.optString("acodec", "").startsWith("mp4a") ? "audio/mp4" : "webm".equals(ext) ? "audio/webm" : "audio/mpeg");
            long expires;
            try {
                expires = Long.parseLong(Uri.parse(url).getQueryParameter("expire")) * 1000;
            } catch (Exception e) {
                expires = System.currentTimeMillis() + 3 * 3600 * 1000;
            }
            return new Stream(url, headers, type, j.optString("protocol", "https").startsWith("http"), expires - 10 * 60 * 1000);
        }

        /**
         * Looks several songs up in ONE yt-dlp run, so the slow Python start-up is paid once for the whole
         * batch instead of once per song. Used for the look-ahead, so upcoming songs are ready much sooner.
         * Anything this misses is still looked up on its own when someone actually plays it.
         */
        void resolveMany(List<String> ids) {
            long now = System.currentTimeMillis();
            List<String> need = new ArrayList<>();
            for (String id : ids) {
                if (id == null || !ID_RE.matcher(id).matches() || need.contains(id)) continue;
                Stream s = cache.get(id);
                if ((s == null || s.expires <= now) && pending.get(id) == null) need.add(id);
            }
            if (need.isEmpty()) return;
            background.execute(() -> {
                boolean slot = false;
                try {
                    lookAhead.acquire();
                    slot = true;
                    List<String> args = new ArrayList<>(Arrays.asList("-j", "--no-playlist", "-f", format));
                    for (String id : need) args.add(watchUrl(id));
                    boolean js = isVideo || !quickAllowed();
                    Run r;
                    try {
                        r = ytdlp(args, js, 180000, null, null, null);
                    } catch (Exception e) {
                        return;
                    }
                    for (String l : r.out.split("\n")) {
                        String t = l.trim();
                        if (!t.startsWith("{")) continue;
                        try {
                            JSONObject j = new JSONObject(t);
                            String id = j.optString("id", "");
                            if (ID_RE.matcher(id).matches() && !j.optBoolean("is_live")) cache.put(id, parse(j));
                        } catch (Exception ignored) {}
                    }
                    scheduleSave();
                } catch (InterruptedException ignored) {
                } finally {
                    if (slot) lookAhead.release();
                }
            });
        }

        void forget(String id) {
            cache.remove(id);
        }

        /** The quick link was refused: use the full way for this song from now on. */
        void refused(String id) {
            cache.remove(id);
            needsFull.add(id);
        }
    }

    // ---------- small helpers ----------

    static byte[] fetchBytes(String url, int timeoutMs, int maxBytes) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(timeoutMs);
            c.setReadTimeout(timeoutMs);
            c.setRequestProperty("Accept", "image/jpeg,image/*");
            if (c.getResponseCode() != 200) return null;
            try (InputStream in = c.getInputStream()) {
                return readAll(in, maxBytes);
            }
        } catch (IOException e) {
            return null;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    static byte[] readAll(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[32 * 1024];
        for (int r; (r = in.read(buf)) > 0; ) {
            out.write(buf, 0, r);
            if (out.size() > maxBytes) throw new IOException("answer too big");
        }
        return out.toByteArray();
    }

    private static void download(String url, File to) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(to)) {
                byte[] buf = new byte[64 * 1024];
                for (int r; (r = in.read(buf)) > 0; ) out.write(buf, 0, r);
            }
        } finally {
            c.disconnect();
        }
    }

    static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    static String firstMatch(Pattern p, String s) {
        Matcher m = p.matcher(s);
        return m.find() ? m.group(1) : null;
    }

    static final class EngineException extends Exception {
        EngineException(String message) {
            super(message);
        }
    }
}
