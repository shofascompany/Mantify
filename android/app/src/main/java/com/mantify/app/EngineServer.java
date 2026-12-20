package com.mantify.app;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONObject;

/**
 * A small web server on 127.0.0.1 inside the app: the app's page asks it for the same /api/...
 * addresses as the Mantify server on a computer (see EngineRoutes). Only this phone can reach it, and
 * every request must carry the key the app got from EnginePlugin.start, so other apps can't use it.
 */
final class EngineServer {

    interface Handler {
        void handle(Request req, Response res) throws Exception;
    }

    private static final int MAX_HEADER_LINE = 16 * 1024;
    private static final int MAX_BODY = 2 * 1024 * 1024;

    private final ServerSocket socket;
    private final String key;
    private final Handler handler;
    private final ExecutorService pool;

    EngineServer(int preferredPort, Handler handler) throws IOException {
        this.handler = handler;
        this.key = randomKey();
        InetAddress loopback = InetAddress.getByName("127.0.0.1");
        ServerSocket s;
        try {
            s = new ServerSocket(preferredPort, 64, loopback);
        } catch (IOException taken) {
            s = new ServerSocket(0, 64, loopback);
        }
        socket = s;
        AtomicInteger n = new AtomicInteger();
        pool = Executors.newCachedThreadPool((r) -> {
            Thread t = new Thread(r, "mantify-http-" + n.incrementAndGet());
            t.setDaemon(true);
            return t;
        });
        Thread accept = new Thread(this::acceptLoop, "mantify-http-accept");
        accept.setDaemon(true);
        accept.start();
    }

    int port() {
        return socket.getLocalPort();
    }

    String key() {
        return key;
    }

    private void acceptLoop() {
        while (!socket.isClosed()) {
            try {
                Socket s = socket.accept();
                pool.execute(() -> serve(s));
            } catch (IOException e) {
                if (socket.isClosed()) return;
            }
        }
    }

    private void serve(Socket s) {
        try (Socket client = s) {
            client.setSoTimeout(20000);
            Request req = Request.read(client.getInputStream());
            if (req == null) return;
            client.setSoTimeout(0); // answers can take long (streaming, downloads)
            Response res = new Response(client.getOutputStream(), req.header("origin"));
            if ("OPTIONS".equals(req.method)) {
                res.header("Access-Control-Allow-Methods", "GET, POST");
                res.header("Access-Control-Allow-Headers", "Content-Type, Range, Authorization");
                res.header("Access-Control-Allow-Private-Network", "true");
                res.header("Access-Control-Max-Age", "600");
                res.send(204, null, new byte[0]);
                return;
            }
            if (!key.equals(req.param("k"))) {
                res.error(403, "Not allowed.");
                return;
            }
            try {
                handler.handle(req, res);
            } catch (IOException e) {
                // The app went away (song skipped, page closed): nothing to answer.
            } catch (Exception e) {
                if (!res.started()) res.error(500, e.getMessage() != null ? e.getMessage() : "Something went wrong.");
            }
        } catch (IOException ignored) {}
    }

    private static String randomKey() {
        byte[] b = new byte[18];
        new SecureRandom().nextBytes(b);
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x));
        return sb.toString();
    }

    // ---------- requests ----------

    static final class Request {
        String method;
        String path;
        final Map<String, String> query = new HashMap<>();
        final Map<String, String> headers = new HashMap<>();
        byte[] body = new byte[0];

        String header(String name) {
            return headers.get(name.toLowerCase(Locale.ROOT));
        }

        String param(String name) {
            return query.get(name);
        }

        String param(String name, String fallback) {
            String v = query.get(name);
            return v == null ? fallback : v;
        }

        static Request read(InputStream raw) throws IOException {
            InputStream in = new BufferedInputStream(raw);
            String line = readLine(in);
            if (line == null || line.isEmpty()) return null;
            String[] parts = line.split(" ");
            if (parts.length < 2) return null;
            Request r = new Request();
            r.method = parts[0].toUpperCase(Locale.ROOT);
            String target = parts[1];
            int q = target.indexOf('?');
            r.path = decode(q < 0 ? target : target.substring(0, q));
            if (q >= 0) {
                for (String pair : target.substring(q + 1).split("&")) {
                    if (pair.isEmpty()) continue;
                    int eq = pair.indexOf('=');
                    String k = decode(eq < 0 ? pair : pair.substring(0, eq));
                    String v = eq < 0 ? "" : decode(pair.substring(eq + 1));
                    r.query.put(k, v);
                }
            }
            for (String h; (h = readLine(in)) != null && !h.isEmpty(); ) {
                int c = h.indexOf(':');
                if (c > 0) r.headers.put(h.substring(0, c).trim().toLowerCase(Locale.ROOT), h.substring(c + 1).trim());
            }
            String len = r.header("content-length");
            if (len != null) {
                int n = Integer.parseInt(len.trim());
                if (n < 0 || n > MAX_BODY) throw new IOException("request too big");
                byte[] body = new byte[n];
                int got = 0;
                while (got < n) {
                    int x = in.read(body, got, n - got);
                    if (x < 0) throw new IOException("request cut off");
                    got += x;
                }
                r.body = body;
            }
            return r;
        }

        /** One line without its line break; "" for an empty line or the end of the stream. */
        private static String readLine(InputStream in) throws IOException {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            for (int c; (c = in.read()) >= 0; ) {
                if (c == '\n') break;
                if (c != '\r') b.write(c);
                if (b.size() > MAX_HEADER_LINE) throw new IOException("header too long");
            }
            return b.toString("ISO-8859-1");
        }

        private static String decode(String s) {
            try {
                return URLDecoder.decode(s, "UTF-8");
            } catch (Exception e) {
                return s;
            }
        }
    }

    // ---------- answers ----------

    static final class Response {
        private final OutputStream out;
        private final String origin;
        private final Map<String, String> headers = new LinkedHashMap<>();
        private boolean started;

        Response(OutputStream out, String origin) {
            this.out = out;
            this.origin = origin;
        }

        boolean started() {
            return started;
        }

        void header(String name, String value) {
            if (value != null) headers.put(name, value);
        }

        /** Sends the status line and headers; the body follows on body(). The connection closes after it. */
        OutputStream start(int status, String type) throws IOException {
            if (started) throw new IllegalStateException("answer already started");
            started = true;
            StringBuilder sb = new StringBuilder();
            sb.append("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n");
            if (type != null) sb.append("Content-Type: ").append(type).append("\r\n");
            // The app's page is http://localhost (Capacitor); it may read these answers.
            if (origin != null && (origin.equals("http://localhost") || origin.equals("https://localhost"))) {
                sb.append("Access-Control-Allow-Origin: ").append(origin).append("\r\n");
                sb.append("Vary: Origin\r\n");
                sb.append("Access-Control-Expose-Headers: Content-Length, Content-Range, Content-Disposition\r\n");
            }
            for (Map.Entry<String, String> h : headers.entrySet()) sb.append(h.getKey()).append(": ").append(h.getValue()).append("\r\n");
            sb.append("Connection: close\r\n\r\n");
            out.write(sb.toString().getBytes(StandardCharsets.UTF_8));
            return out;
        }

        void send(int status, String type, byte[] body) throws IOException {
            header("Content-Length", String.valueOf(body.length));
            start(status, type).write(body);
            out.flush();
        }

        void json(int status, String json) throws IOException {
            header("Cache-Control", "no-store");
            send(status, "application/json; charset=utf-8", json.getBytes(StandardCharsets.UTF_8));
        }

        void json(int status, JSONObject json) throws IOException {
            json(status, json.toString());
        }

        void error(int status, String message) throws IOException {
            JSONObject o = new JSONObject();
            try {
                o.put("error", message);
            } catch (Exception ignored) {}
            json(status, o);
        }

        private static String reason(int status) {
            switch (status) {
                case 200: return "OK";
                case 202: return "Accepted";
                case 204: return "No Content";
                case 206: return "Partial Content";
                case 400: return "Bad Request";
                case 403: return "Forbidden";
                case 404: return "Not Found";
                case 416: return "Range Not Satisfiable";
                case 500: return "Internal Server Error";
                case 502: return "Bad Gateway";
                case 503: return "Service Unavailable";
                default: return "Status";
            }
        }
    }
}
