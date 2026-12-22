package com.mantify.app;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The engine's /api/... pages: the same addresses and answers as the Mantify server on a computer
 * (server/index.js), for everything that needs yt-dlp or ffmpeg, plus /proxy, which lets the app's
 * catalog code (src/lib/phoneApi.js) reach the music service's pages.
 */
final class EngineRoutes implements EngineServer.Handler {

    private static final int BITRATE = 320;
    private static final long FILE_TTL = 30 * 60 * 1000;
    private static final Pattern STREAM = Pattern.compile("^/api/(stream|video|prepare|thumb|file)/([^/]+)$");
    private static final Pattern PROXY_HOSTS = Pattern.compile("^(www\\.|music\\.|m\\.)?youtube\\.com$|^suggestqueries\\.google\\.com$|^i\\.ytimg\\.com$|^(yt3|lh3)\\.googleusercontent\\.com$|^yt3\\.ggpht\\.com$");
    private static final Pattern ART_URL = Pattern.compile("^https://(i\\.ytimg\\.com|yt3\\.googleusercontent\\.com|lh3\\.googleusercontent\\.com|yt3\\.ggpht\\.com)/.*");
    private static final Pattern LOOKUP_URL = Pattern.compile("^(ytsearch\\d{1,2}:.{1,200}|https://www\\.youtube\\.com/watch\\?v=[A-Za-z0-9_-]{11}|https://www\\.youtube\\.com/playlist\\?list=[\\w-]{10,64})$");
    private static final Pattern DL_LINE = Pattern.compile("^@@DL (\\S+) (\\S+) (\\S+)");
    private static final Pattern FF_TIME = Pattern.compile("^out_time_(?:us|ms)=(\\d+)");
    private static final String DL_TEMPLATE = "download:@@DL %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s";

    private final Engine engine;
    private final Map<String, Converted> files = new ConcurrentHashMap<>(); // fileId -> file
    private final Map<String, String> byVideo = new ConcurrentHashMap<>(); // videoId -> fileId (downloading again is instant)

    private static final class Converted {
        File file;
        String name;
        JSONObject tags;
    }

    EngineRoutes(Engine engine) {
        this.engine = engine;
    }

    @Override
    public void handle(EngineServer.Request req, EngineServer.Response res) throws Exception {
        String path = req.path;
        if ("POST".equals(req.method) && "/proxy".equals(path)) {
            proxy(req, res);
            return;
        }
        if (!"GET".equals(req.method) && !"HEAD".equals(req.method)) {
            res.error(404, "Not found");
            return;
        }
        switch (path) {
            case "/api/health":
                health(res);
                return;
            case "/api/prepare":
                prepare(req, res, req.param("ids", ""));
                return;
            case "/api/convert":
                convert(req, res);
                return;
            case "/api/art":
                art(req, res);
                return;
            case "/api/suggest":
                suggest(req, res);
                return;
            case "/api/lookup":
                lookup(req, res);
                return;
            default:
        }
        // The songs on this phone (LocalMusic): their sound, with seeking, and their cover pictures.
        if (path.startsWith("/api/local/")) {
            LocalMusic.serveAudio(engine.app, req, res, path.substring("/api/local/".length()));
            return;
        }
        if (path.startsWith("/api/localart/")) {
            LocalMusic.serveArt(engine.app, res, path.substring("/api/localart/".length()));
            return;
        }
        Matcher m = STREAM.matcher(path);
        if (m.matches()) {
            String what = m.group(1), id = m.group(2);
            switch (what) {
                case "stream":
                    relay(req, res, engine.audio, id);
                    return;
                case "video":
                    relay(req, res, engine.video, id);
                    return;
                case "prepare":
                    prepare(req, res, id);
                    return;
                case "thumb":
                    thumb(res, id);
                    return;
                case "file":
                    file(res, id);
                    return;
                default:
            }
        }
        res.error(404, "Not found");
    }

    // ---------- status ----------

    private void health(EngineServer.Response res) throws Exception {
        JSONObject o = new JSONObject();
        o.put("ok", true);
        o.put("app", "mantify");
        o.put("phone", true);
        o.put("ffmpeg", engine.initError() == null);
        o.put("ready", engine.isReady());
        if (engine.initError() != null) o.put("error", engine.initError());
        o.put("version", engine.version());
        o.put("urls", new JSONObject().put("http", new JSONArray()).put("https", new JSONArray()));
        res.json(200, o);
    }

    // ---------- playing ----------

    /** Looks songs up before they're played, so they start at once (now=1: someone is about to hear it). */
    private void prepare(EngineServer.Request req, EngineServer.Response res, String ids) throws IOException {
        Engine.Resolver r = "1".equals(req.param("video")) ? engine.video : engine.audio;
        boolean now = "1".equals(req.param("now"));
        java.util.List<String> list = new java.util.ArrayList<>();
        for (String id : ids.split(",")) {
            if (Engine.ID_RE.matcher(id).matches() && !list.contains(id) && list.size() < 8) list.add(id);
        }
        if (now) {
            // Someone is waiting: look each up at once (skips the queue).
            for (String id : list) r.resolve(id, true);
        } else if (!list.isEmpty()) {
            // Look-ahead: the whole batch in one yt-dlp run (one Python start-up for all of them).
            r.resolveMany(list);
        }
        res.send(list.isEmpty() ? 400 : 202, "text/plain", new byte[0]);
    }

    /** Relays the media with seeking (HTTP Range); a refused or expired link is looked up again. */
    private void relay(EngineServer.Request req, EngineServer.Response res, Engine.Resolver resolver, String id) throws Exception {
        if (!Engine.ID_RE.matcher(id).matches()) {
            res.error(400, "Bad song id");
            return;
        }
        String range = req.header("range");
        for (int attempt = 0; attempt < 2; attempt++) {
            Engine.Stream s;
            try {
                s = resolver.resolve(id, true).get(180, TimeUnit.SECONDS);
            } catch (ExecutionException e) {
                Throwable c = e.getCause() != null ? e.getCause() : e;
                res.error(502, Engine.friendlyError(c.getMessage()));
                return;
            } catch (TimeoutException e) {
                res.error(502, "The music service took too long to answer. Try again.");
                return;
            }
            if (!s.http) {
                res.error(502, "This can't be played here right now. Download it instead.");
                return;
            }
            HttpURLConnection c = (HttpURLConnection) new URL(s.url).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            for (Map.Entry<String, String> h : s.headers.entrySet()) c.setRequestProperty(h.getKey(), h.getValue());
            c.setRequestProperty("Accept-Encoding", "identity");
            // Always ask for a byte range: a request without one is held to about playback speed.
            c.setRequestProperty("Range", range != null ? range : "bytes=0-");
            int code;
            try {
                code = c.getResponseCode();
            } catch (IOException e) {
                c.disconnect();
                resolver.forget(id);
                continue;
            }
            if (code == 403 || code == 404 || code == 410) {
                c.disconnect();
                resolver.refused(id);
                continue;
            }
            if (code >= 400) {
                c.disconnect();
                res.error(code == 416 ? 416 : 502, "This song could not be streamed right now. Try again, or download it.");
                return;
            }
            boolean whole = range == null && code == 206; // the app asked for the whole file
            res.header("Accept-Ranges", "bytes");
            res.header("Cache-Control", "no-store");
            res.header("Content-Length", c.getHeaderField("Content-Length"));
            if (!whole) res.header("Content-Range", c.getHeaderField("Content-Range"));
            try (InputStream in = c.getInputStream()) {
                OutputStream out = res.start(whole ? 200 : code, s.type);
                byte[] buf = new byte[64 * 1024];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                out.flush();
            } finally {
                c.disconnect();
            }
            return;
        }
        if (!res.started()) res.error(502, "This song could not be streamed right now. Try again, or download it.");
    }

    // ---------- pictures ----------

    private void thumb(EngineServer.Response res, String id) throws IOException {
        if (!Engine.ID_RE.matcher(id).matches()) {
            res.send(400, "text/plain", new byte[0]);
            return;
        }
        for (String name : new String[] { "maxresdefault", "hq720", "hqdefault", "mqdefault" }) {
            byte[] b = Engine.fetchBytes("https://i.ytimg.com/vi/" + id + "/" + name + ".jpg", 8000, 8 << 20);
            if (b != null && b.length > 0) {
                res.header("Cache-Control", "public, max-age=86400");
                res.send(200, "image/jpeg", b);
                return;
            }
        }
        res.send(404, "text/plain", new byte[0]);
    }

    private void art(EngineServer.Request req, EngineServer.Response res) throws IOException {
        String url = req.param("u", "");
        if (!ART_URL.matcher(url).matches()) {
            res.send(400, "text/plain", new byte[0]);
            return;
        }
        byte[] b = Engine.fetchBytes(url, 8000, 8 << 20);
        if (b == null) {
            res.send(404, "text/plain", new byte[0]);
            return;
        }
        res.header("Cache-Control", "public, max-age=86400");
        res.send(200, "image/jpeg", b);
    }

    // ---------- the catalog's helpers ----------

    /** The app's catalog code reaches the music service's pages through here. */
    private void proxy(EngineServer.Request req, EngineServer.Response res) throws Exception {
        JSONObject j = new JSONObject(new String(req.body, StandardCharsets.UTF_8));
        URL url = new URL(j.getString("url"));
        if (!"https".equals(url.getProtocol()) || !PROXY_HOSTS.matcher(url.getHost()).matches()) {
            res.error(403, "Not allowed.");
            return;
        }
        String method = j.optString("method", "GET").toUpperCase(Locale.ROOT);
        if (!Arrays.asList("GET", "POST", "HEAD").contains(method)) method = "GET";
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestMethod(method);
        JSONObject headers = j.optJSONObject("headers");
        if (headers != null) {
            for (Iterator<String> it = headers.keys(); it.hasNext(); ) {
                String k = it.next();
                String lower = k.toLowerCase(Locale.ROOT);
                if (lower.equals("host") || lower.equals("content-length") || lower.equals("connection") || lower.equals("accept-encoding")) continue;
                c.setRequestProperty(k, headers.optString(k));
            }
        }
        try {
            if (!j.isNull("body") && "POST".equals(method)) {
                byte[] body = j.getString("body").getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(body.length);
                try (OutputStream os = c.getOutputStream()) {
                    os.write(body);
                }
            }
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            byte[] data = in == null || "HEAD".equals(method) ? new byte[0] : Engine.readAll(in, 30 << 20);
            if (in != null) in.close();
            res.header("Cache-Control", "no-store");
            String type = c.getContentType();
            res.send(code, type != null ? type : "application/octet-stream", data);
        } finally {
            c.disconnect();
        }
    }

    /** Search-as-you-type suggestions (the app asks this page directly). */
    private void suggest(EngineServer.Request req, EngineServer.Response res) throws Exception {
        String q = req.param("q", "").trim();
        JSONArray list = new JSONArray();
        if (!q.isEmpty()) {
            if (q.length() > 100) q = q.substring(0, 100);
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL("https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=en&q=" + java.net.URLEncoder.encode(q, "UTF-8")).openConnection();
                c.setConnectTimeout(7000);
                c.setReadTimeout(7000);
                if (c.getResponseCode() == 200) {
                    String type = String.valueOf(c.getContentType());
                    Matcher cs = Pattern.compile("charset=([\\w-]+)", Pattern.CASE_INSENSITIVE).matcher(type);
                    Charset charset = StandardCharsets.UTF_8;
                    if (cs.find()) {
                        try {
                            charset = Charset.forName(cs.group(1));
                        } catch (Exception ignored) {}
                    }
                    byte[] data;
                    try (InputStream in = c.getInputStream()) {
                        data = Engine.readAll(in, 1 << 20);
                    }
                    JSONArray words = new JSONArray(new String(data, charset)).optJSONArray(1);
                    for (int i = 0; words != null && i < words.length() && list.length() < 8; i++) {
                        Object w = words.opt(i);
                        if (w instanceof String) list.put(((String) w).replaceAll("(?i)youtube music|youtube", "Mantify"));
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (c != null) c.disconnect();
            }
        }
        res.json(200, list.toString());
    }

    /** yt-dlp's own lookups, the robust backup for search, playlists and song details. */
    private void lookup(EngineServer.Request req, EngineServer.Response res) throws Exception {
        String u = req.param("u", "");
        if (!LOOKUP_URL.matcher(u).matches()) {
            res.error(400, "Not found.");
            return;
        }
        try {
            Engine.Run r = engine.ytdlpFast(Arrays.asList("--flat-playlist", "-J", "--playlist-end", "300", u), 150000, null);
            res.json(200, r.out.trim());
        } catch (Engine.EngineException e) {
            res.error(502, Engine.friendlyError(e.getMessage()));
        }
    }

    // ---------- downloads: song -> 320 kbps MP3 ----------

    /** Server-Sent Events, like the server's /api/convert: progress while the song downloads and converts. */
    private void convert(EngineServer.Request req, EngineServer.Response res) throws Exception {
        res.header("Cache-Control", "no-cache, no-transform");
        Sse sse = new Sse(res.start(200, "text/event-stream"));
        String id = extractId(req.param("id", req.param("url", "")));
        if (id == null) {
            sse.send("fail", new JSONObject().put("error", "Song not found."));
            return;
        }
        String kind = "song".equals(req.param("kind")) ? "song" : "video";
        String title = clip(req.param("title", ""), 300);
        String artist = "song".equals(kind) ? firstNonEmpty(req.param("artist"), req.param("channel")) : firstNonEmpty(req.param("channel"), req.param("artist"));
        String album = clip(req.param("album", ""), 200);
        String cover = req.param("cover", "");
        double duration = parseDouble(req.param("duration"));
        JSONObject tags = new JSONObject()
            .put("title", title.isEmpty() ? "Untitled" : oneLine(title))
            .put("artist", artist.isEmpty() ? "Unknown artist" : oneLine(clip(artist, 200)))
            .put("album", oneLine(album));

        String cachedId = byVideo.get(id);
        Converted cached = cachedId == null ? null : files.get(cachedId);
        if (cached != null && cached.file.exists()) {
            sse.send("done", done(cachedId, cached, id, duration).put("cached", true));
            return;
        }

        String job = UUID.randomUUID().toString();
        ScheduledFuture<?> ping = engine.timers.scheduleAtFixedRate(() -> {
            if (!sse.ping()) engine.cancel(job);
        }, 15, 15, TimeUnit.SECONDS);
        File src = null;
        File raw = new File(engine.work, job + ".raw.mp3");
        File out = new File(engine.work, job + ".mp3");
        try {
            sse.progress("queued", -1);
            engine.converting.acquire();
            try {
                if (sse.closed()) return;
                sse.progress("preparing", -1);
                //noinspection ResultOfMethodCallIgnored
                engine.work.mkdirs();

                // 1. The audio, as the service offers it (most of the progress bar).
                // --concurrent-fragments: pull the audio's pieces in parallel, so it downloads much faster.
                List<String> args = Arrays.asList("--no-playlist", "--newline", "--no-part", "--concurrent-fragments", "5", "-f", "ba/b", "--match-filter", "!is_live",
                    "--progress-template", DL_TEMPLATE, "-o", new File(engine.work, job + ".src.%(ext)s").getAbsolutePath(), Engine.watchUrl(id));
                Engine.Lines onLine = (line) -> {
                    Matcher m = DL_LINE.matcher(line);
                    if (!m.find()) return;
                    double got = parseDouble(m.group(1)), total = parseDouble(m.group(2));
                    if (total <= 0) total = parseDouble(m.group(3));
                    if (total > 0) sse.progress("downloading", 0.5 * Math.min(1, got / total));
                };
                boolean js = !engine.quickAllowed();
                Engine.Run r = engine.ytdlp(args, js, 15 * 60 * 1000, job, onLine, onLine);
                if (r.code != 0 && !js && !sse.closed()) {
                    String e = Engine.lastError(r.err);
                    if (!Engine.finalError(e)) {
                        engine.quickFailed(e);
                        sse.progress("preparing", -1);
                        r = engine.ytdlp(args, true, 15 * 60 * 1000, job, onLine, onLine);
                    }
                }
                if (sse.closed()) return;
                if (r.code != 0) {
                    String e = Engine.lastError(r.err);
                    throw new Engine.EngineException(e.contains("does not pass filter") ? "This is a live stream or has no audio, so it cannot be converted." : e.isEmpty() ? "Download failed." : e);
                }
                src = findSource(job);
                if (src == null) throw new Engine.EngineException("Download failed.");

                // 2. To MP3 (the other half: on a phone, converting takes about as long as downloading).
                // compression_level 7: the encoder's faster mode; at 320 kbps it sounds the same.
                final double seconds = duration;
                Engine.Run enc = engine.ffmpeg(Arrays.asList("-hide_banner", "-loglevel", "error", "-y", "-nostdin", "-i", src.getAbsolutePath(),
                    "-vn", "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", BITRATE + "k", "-compression_level", "7", "-progress", "pipe:1", "-f", "mp3", raw.getAbsolutePath()),
                    15 * 60 * 1000, job, (line) -> {
                        Matcher m = FF_TIME.matcher(line);
                        if (m.find() && seconds > 0) sse.progress("downloading", 0.5 + 0.5 * Math.min(1, Double.parseDouble(m.group(1)) / 1e6 / seconds));
                    });
                if (sse.closed()) return;
                if (enc.code != 0 || raw.length() < 8000) throw new Engine.EngineException("Converting to MP3 failed.");

                // 3. Names and a square cover in the file.
                sse.progress("tagging", -1);
                Mp3Tags.write(raw, out, tags.getString("title"), tags.getString("artist"), tags.optString("album"), coverFor(id, cover));
                Converted c = new Converted();
                c.file = out;
                c.name = safeName(tags.getString("artist") + " - " + tags.getString("title")) + ".mp3";
                c.tags = tags;
                files.put(job, c);
                byVideo.put(id, job);
                engine.timers.schedule(() -> {
                    files.remove(job);
                    byVideo.remove(id, job);
                    //noinspection ResultOfMethodCallIgnored
                    out.delete();
                }, FILE_TTL, TimeUnit.MILLISECONDS);
                sse.send("done", done(job, c, id, duration));
            } finally {
                engine.converting.release();
            }
        } catch (Engine.EngineException e) {
            sse.send("fail", new JSONObject().put("error", Engine.friendlyError(e.getMessage())));
        } catch (Exception e) {
            sse.send("fail", new JSONObject().put("error", "Download failed (" + e.getClass().getSimpleName() + ": " + e.getMessage() + ")."));
        } finally {
            ping.cancel(false);
            if (src != null) //noinspection ResultOfMethodCallIgnored
                src.delete();
            //noinspection ResultOfMethodCallIgnored
            raw.delete();
            if (sse.closed() && !files.containsKey(job)) //noinspection ResultOfMethodCallIgnored
                out.delete();
        }
    }

    private JSONObject done(String fileId, Converted c, String id, double duration) throws Exception {
        JSONObject meta = new JSONObject(c.tags.toString()).put("id", id).put("bitrate", BITRATE);
        if (duration > 0) meta.put("duration", duration);
        return new JSONObject().put("fileId", fileId).put("name", c.name).put("size", c.file.length()).put("meta", meta).put("cloud", false);
    }

    private File findSource(String job) {
        File[] list = engine.work.listFiles();
        if (list == null) return null;
        for (File f : list) if (f.getName().startsWith(job + ".src.") && f.length() > 0) return f;
        return null;
    }

    /** The best cover: the music catalog's square art first, then the video's picture. */
    private static byte[] coverFor(String id, String hint) {
        List<String[]> list = new ArrayList<>();
        if (hint != null && hint.matches("^https://(yt3|lh3)\\.googleusercontent\\.com/.*")) list.add(new String[] { hint, "" });
        for (String n : new String[] { "maxresdefault", "hq720" }) list.add(new String[] { "https://i.ytimg.com/vi/" + id + "/" + n + ".jpg", "" });
        for (String n : new String[] { "sddefault", "hqdefault" }) list.add(new String[] { "https://i.ytimg.com/vi/" + id + "/" + n + ".jpg", "letterbox" });
        for (String[] c : list) {
            byte[] b = Engine.fetchBytes(c[0], 8000, 8 << 20);
            if (b == null || b.length < 2000) continue;
            try {
                byte[] square = Mp3Tags.squareCover(b, !c[1].isEmpty());
                if (square != null) return square;
            } catch (Throwable ignored) {}
        }
        return null;
    }

    private void file(EngineServer.Response res, String fileId) throws IOException {
        Converted c = files.get(fileId);
        if (c == null || !c.file.exists()) {
            res.error(404, "This file has expired. Download the song again.");
            return;
        }
        res.header("Content-Length", String.valueOf(c.file.length()));
        res.header("Content-Disposition", "attachment; filename=\"" + c.name.replace("\"", "'").replaceAll("[^\\x20-\\x7e]", "_") + "\"");
        OutputStream out = res.start(200, "audio/mpeg");
        try (InputStream in = new FileInputStream(c.file)) {
            byte[] buf = new byte[64 * 1024];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
        }
        out.flush();
    }

    // ---------- helpers ----------

    /** One Server-Sent Events answer; closed() turns true once the app stops listening. */
    private static final class Sse {
        private final OutputStream out;
        private volatile boolean closed;
        private long lastProgress;

        Sse(OutputStream out) {
            this.out = out;
        }

        boolean closed() {
            return closed;
        }

        synchronized void send(String event, JSONObject data) {
            write("event: " + event + "\ndata: " + data + "\n\n");
        }

        /** pct < 0: no percentage (a new phase). At most ~3 updates a second. */
        void progress(String phase, double pct) {
            long now = System.currentTimeMillis();
            if (pct >= 0 && pct < 1 && now - lastProgress < 300) return;
            lastProgress = now;
            try {
                JSONObject o = new JSONObject().put("phase", phase);
                if (pct >= 0) o.put("pct", pct);
                send("progress", o);
            } catch (Exception ignored) {}
        }

        synchronized boolean ping() {
            write(": ping\n\n");
            return !closed;
        }

        private void write(String s) {
            if (closed) return;
            try {
                out.write(s.getBytes(StandardCharsets.UTF_8));
                out.flush();
            } catch (IOException e) {
                closed = true;
            }
        }
    }

    private static String extractId(String input) {
        if (input == null) return null;
        String s = input.trim();
        if (Engine.ID_RE.matcher(s).matches()) return s;
        Matcher m = Pattern.compile("(?:v=|youtu\\.be/|/shorts/|/embed/|/live/)([A-Za-z0-9_-]{11})").matcher(s);
        return m.find() ? m.group(1) : null;
    }

    private static String safeName(String s) {
        String n = String.valueOf(s).replaceAll("[\\\\/:*?\"<>|\\u0000-\\u001f]+", " ").replaceAll("\\s+", " ").trim();
        if (n.length() > 150) n = n.substring(0, 150);
        return n.isEmpty() ? "track" : n;
    }

    private static String oneLine(String s) {
        return String.valueOf(s).replaceAll("[\\r\\n]+", " ").trim();
    }

    private static String clip(String s, int max) {
        String v = s == null ? "" : s.trim();
        return v.length() > max ? v.substring(0, max) : v;
    }

    private static String firstNonEmpty(String a, String b) {
        if (a != null && !a.trim().isEmpty()) return a.trim();
        return b == null ? "" : b.trim();
    }

    private static double parseDouble(String s) {
        try {
            return s == null ? 0 : Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return 0;
        }
    }
}
