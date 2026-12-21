package com.mantify.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.util.LruCache;
import android.util.Size;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The songs on this phone: the list (without voice notes, call recordings, ringtones, chat apps'
 * audio and short clips), and their sound and pictures for the app's player. The engine serves
 * them at /api/local/<id> (with seeking) and /api/localart/<id> (see EngineRoutes).
 */
final class LocalMusic {

    static final Pattern ID = Pattern.compile("^\\d{1,18}$");
    private static final long MIN_MS = 30_000;
    /** Folders whose sounds are not your music: chat apps, recorders, system sounds, other apps' own files. */
    private static final Pattern SKIP_FOLDER = Pattern.compile(
        "(^|/)android/(media|data|obb)/|whatsapp|telegram|signal|viber|messenger|wechat|snapchat|instagram|facebook|tiktok|"
            + "(^|/)imo|record|voice|(^|/)calls?(/|$)|call ?rec|ringtone|notification|alarm|podcast|audiobook|(^|/)sounds?/"
    );
    /** File names chat apps and recorders give: PTT-20240101-WA0001.opus, AUD-..., Call_..., Voice ..., Recording ... */
    private static final Pattern SKIP_NAME = Pattern.compile("^(ptt|aud)-\\d|-wa\\d{3,}|^(call|voice|recording|rec)[ _-]");
    private static final Pattern SKIP_MIME = Pattern.compile("^audio/(amr|amr-wb|3gpp2?|x-wav-voice)$");

    private static final LruCache<String, byte[]> ART = new LruCache<String, byte[]>(12 << 20) {
        @Override
        protected int sizeOf(String key, byte[] value) {
            return Math.max(1, value.length);
        }
    };

    private LocalMusic() {}

    static String permission() {
        return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    static boolean allowed(Context c) {
        return c.checkSelfPermission(permission()) == PackageManager.PERMISSION_GRANTED;
    }

    static Uri uriOf(String id) {
        return ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, Long.parseLong(id));
    }

    // ---------- the list ----------

    static JSONArray list(Context c) throws Exception {
        List<String> cols = new ArrayList<>();
        for (String s : new String[] {
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.ALBUM_ID,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.DATE_ADDED,
            MediaStore.Audio.Media.DATE_MODIFIED,
            MediaStore.Audio.Media.MIME_TYPE,
            MediaStore.Audio.Media.DISPLAY_NAME,
            MediaStore.Audio.Media.TRACK,
            MediaStore.Audio.Media.YEAR,
        }) cols.add(s);
        String folderCol = Build.VERSION.SDK_INT >= 29 ? MediaStore.Audio.Media.RELATIVE_PATH : MediaStore.Audio.Media.DATA;
        cols.add(folderCol);
        // The genre from the song's tags (Android 11+ keeps it with the song).
        String genreCol = Build.VERSION.SDK_INT >= 30 ? MediaStore.Audio.Media.GENRE : null;
        if (genreCol != null) cols.add(genreCol);

        StringBuilder where = new StringBuilder();
        where.append(MediaStore.Audio.Media.IS_MUSIC).append(" != 0");
        where.append(" AND ").append(MediaStore.Audio.Media.DURATION).append(" >= ").append(MIN_MS);
        where.append(" AND ").append(MediaStore.Audio.Media.IS_RINGTONE).append(" = 0");
        where.append(" AND ").append(MediaStore.Audio.Media.IS_NOTIFICATION).append(" = 0");
        where.append(" AND ").append(MediaStore.Audio.Media.IS_ALARM).append(" = 0");
        where.append(" AND ").append(MediaStore.Audio.Media.IS_PODCAST).append(" = 0");
        if (Build.VERSION.SDK_INT >= 29) where.append(" AND ").append(MediaStore.Audio.Media.IS_AUDIOBOOK).append(" = 0");
        if (Build.VERSION.SDK_INT >= 31) where.append(" AND ").append(MediaStore.Audio.Media.IS_RECORDING).append(" = 0");

        JSONArray out = new JSONArray();
        ContentResolver cr = c.getContentResolver();
        try (Cursor q = cr.query(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, cols.toArray(new String[0]), where.toString(), null, MediaStore.Audio.Media.DATE_ADDED + " DESC")) {
            if (q == null) return out;
            int iId = q.getColumnIndexOrThrow(MediaStore.Audio.Media._ID);
            int iTitle = q.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE);
            int iArtist = q.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST);
            int iAlbum = q.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM);
            int iAlbumId = q.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID);
            int iDur = q.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION);
            int iAdded = q.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_ADDED);
            int iMod = q.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_MODIFIED);
            int iMime = q.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE);
            int iName = q.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME);
            int iTrack = q.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK);
            int iYear = q.getColumnIndexOrThrow(MediaStore.Audio.Media.YEAR);
            int iFolder = q.getColumnIndexOrThrow(folderCol);
            int iGenre = genreCol != null ? q.getColumnIndex(genreCol) : -1;
            while (q.moveToNext()) {
                String name = str(q, iName);
                String folder = str(q, iFolder);
                if (folder != null && folderCol.equals(MediaStore.Audio.Media.DATA)) {
                    int slash = folder.lastIndexOf('/');
                    folder = slash >= 0 ? folder.substring(0, slash + 1) : "";
                    folder = folder.replaceFirst("^/storage/[^/]+/(\\d+/)?", "").replaceFirst("^/sdcard/", "");
                }
                String mime = str(q, iMime);
                String lowFolder = folder == null ? "" : folder.toLowerCase(Locale.ROOT);
                String lowName = name == null ? "" : name.toLowerCase(Locale.ROOT);
                if (SKIP_FOLDER.matcher(lowFolder).find()) continue;
                if (SKIP_NAME.matcher(lowName).find()) continue;
                if (mime != null && SKIP_MIME.matcher(mime.toLowerCase(Locale.ROOT)).matches()) continue;

                JSONObject o = new JSONObject();
                o.put("id", String.valueOf(q.getLong(iId)));
                o.put("title", str(q, iTitle));
                o.put("artist", known(str(q, iArtist)));
                o.put("album", known(str(q, iAlbum)));
                o.put("albumId", String.valueOf(q.getLong(iAlbumId)));
                o.put("duration", q.getLong(iDur) / 1000.0);
                o.put("added", q.getLong(iAdded));
                o.put("modified", q.getLong(iMod));
                o.put("name", name);
                o.put("folder", folder);
                int track = q.isNull(iTrack) ? 0 : q.getInt(iTrack);
                if (track > 0) o.put("track", track % 1000);
                int year = q.isNull(iYear) ? 0 : q.getInt(iYear);
                if (year > 0) o.put("year", year);
                String genre = iGenre >= 0 ? str(q, iGenre) : null;
                if (genre != null && !genre.trim().isEmpty()) o.put("genre", genre.trim());
                out.put(o);
            }
        }
        return out;
    }

    private static String str(Cursor q, int i) {
        return q.isNull(i) ? null : q.getString(i);
    }

    private static String known(String s) {
        if (s == null) return null;
        String t = s.trim();
        return t.isEmpty() || MediaStore.UNKNOWN_STRING.equals(t) ? null : t;
    }

    // ---------- sound ----------

    /** The song's file, with seeking (HTTP Range), so the app's player can jump anywhere in it. */
    static void serveAudio(Context c, EngineServer.Request req, EngineServer.Response res, String id) throws IOException {
        if (!ID.matcher(id).matches()) {
            res.error(400, "Bad song id");
            return;
        }
        if (!allowed(c)) {
            res.error(403, "Allow Mantify to use your music to play the songs on this phone.");
            return;
        }
        Uri uri = uriOf(id);
        ContentResolver cr = c.getContentResolver();
        ParcelFileDescriptor pfd;
        try {
            pfd = cr.openFileDescriptor(uri, "r");
        } catch (Exception e) {
            pfd = null;
        }
        if (pfd == null) {
            res.error(404, "This song is no longer on your phone.");
            return;
        }
        try (FileInputStream in = new ParcelFileDescriptor.AutoCloseInputStream(pfd)) {
            long total = pfd.getStatSize();
            if (total < 0) total = in.getChannel().size();
            String type = cr.getType(uri);
            if (type == null || !type.startsWith("audio/")) type = "audio/mpeg";

            long start = 0, end = total - 1;
            boolean partial = false;
            String range = req.header("range");
            if (range != null && range.startsWith("bytes=")) {
                String spec = range.substring(6).split(",")[0].trim();
                int dash = spec.indexOf('-');
                if (dash >= 0) {
                    String a = spec.substring(0, dash).trim(), b = spec.substring(dash + 1).trim();
                    try {
                        if (a.isEmpty()) start = Math.max(0, total - Long.parseLong(b));
                        else {
                            start = Long.parseLong(a);
                            if (!b.isEmpty()) end = Math.min(Long.parseLong(b), total - 1);
                        }
                        partial = true;
                    } catch (NumberFormatException ignored) {
                        start = 0;
                        end = total - 1;
                    }
                }
                if (partial && (start >= total || start > end)) {
                    res.header("Content-Range", "bytes */" + total);
                    res.send(416, "text/plain", new byte[0]);
                    return;
                }
            }
            long length = end - start + 1;
            res.header("Accept-Ranges", "bytes");
            res.header("Cache-Control", "no-store");
            res.header("Content-Length", String.valueOf(Math.max(0, length)));
            if (partial) res.header("Content-Range", "bytes " + start + "-" + end + "/" + total);
            OutputStream out = res.start(partial ? 206 : 200, type);
            if ("HEAD".equals(req.method) || length <= 0) {
                out.flush();
                return;
            }
            in.getChannel().position(start);
            byte[] buf = new byte[64 * 1024];
            long left = length;
            while (left > 0) {
                int n = in.read(buf, 0, (int) Math.min(buf.length, left));
                if (n < 0) break;
                out.write(buf, 0, n);
                left -= n;
            }
            out.flush();
        }
    }

    // ---------- pictures ----------

    /** The song's cover picture (from its file, or its album), as a JPEG of at most 512x512. */
    static void serveArt(Context c, EngineServer.Response res, String id) throws IOException {
        if (!ID.matcher(id).matches() || !allowed(c)) {
            res.send(404, "text/plain", new byte[0]);
            return;
        }
        byte[] b = ART.get(id);
        if (b == null) {
            b = loadArt(c, uriOf(id));
            ART.put(id, b == null ? new byte[0] : b);
        }
        res.header("Cache-Control", "private, max-age=604800");
        if (b == null || b.length == 0) res.send(404, "text/plain", new byte[0]);
        else res.send(200, "image/jpeg", b);
    }

    private static byte[] loadArt(Context c, Uri uri) {
        Bitmap bmp = null;
        if (Build.VERSION.SDK_INT >= 29) {
            try {
                bmp = c.getContentResolver().loadThumbnail(uri, new Size(512, 512), null);
            } catch (Throwable ignored) {}
        }
        if (bmp == null) {
            MediaMetadataRetriever r = new MediaMetadataRetriever();
            try {
                r.setDataSource(c, uri);
                byte[] pic = r.getEmbeddedPicture();
                if (pic != null) bmp = decodeSmall(pic, 512);
            } catch (Throwable ignored) {
            } finally {
                try {
                    r.release();
                } catch (Throwable ignored) {}
            }
        }
        if (bmp == null) return null;
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 86, o);
        bmp.recycle();
        return o.toByteArray();
    }

    private static Bitmap decodeSmall(byte[] data, int max) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, bounds);
        int sample = 1;
        while (bounds.outWidth / (sample * 2) >= max && bounds.outHeight / (sample * 2) >= max) sample *= 2;
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = sample;
        Bitmap b = BitmapFactory.decodeByteArray(data, 0, data.length, o);
        if (b == null) return null;
        int w = b.getWidth(), h = b.getHeight();
        if (w <= max && h <= max) return b;
        float k = Math.min(max / (float) w, max / (float) h);
        Bitmap s = Bitmap.createScaledBitmap(b, Math.round(w * k), Math.round(h * k), true);
        if (s != b) b.recycle();
        return s;
    }
}
