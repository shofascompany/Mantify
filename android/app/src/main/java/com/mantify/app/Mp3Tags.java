package com.mantify.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Writes the song's title, artist, album and a square cover into an MP3 (an ID3v2.3 tag, which every
 * music player reads), like the server's writeTags in server/convert.js. The audio is not touched.
 */
final class Mp3Tags {

    private Mp3Tags() {}

    /** Replaces any tag at the start of mp3 with ours and writes the result to out. */
    static void write(File mp3, File out, String title, String artist, String album, byte[] jpeg) throws IOException {
        byte[] tag = tag(title, artist, album, jpeg);
        try (InputStream in = new FileInputStream(mp3); OutputStream os = new FileOutputStream(out)) {
            byte[] head = new byte[10];
            int n = readFully(in, head);
            boolean oldTag = n == 10 && head[0] == 'I' && head[1] == 'D' && head[2] == '3';
            os.write(tag);
            if (oldTag) skipFully(in, syncsafe(head, 6) + ((head[5] & 0x10) != 0 ? 10 : 0)); // rest of the old tag (+ footer)
            else os.write(head, 0, n);
            byte[] buf = new byte[64 * 1024];
            int r;
            while ((r = in.read(buf)) > 0) os.write(buf, 0, r);
        }
    }

    /** A square cover (at most 600 px) from a picture; letterbox: the picture has black bars above and below. */
    static byte[] squareCover(byte[] picture, boolean letterbox) {
        if (picture == null) return null;
        Bitmap src = BitmapFactory.decodeByteArray(picture, 0, picture.length);
        if (src == null) return null;
        int x = 0, y = 0, w = src.getWidth(), h = src.getHeight();
        if (letterbox) {
            int inner = Math.min(h, w * 9 / 16);
            y = (h - inner) / 2;
            h = inner;
        }
        int side = Math.min(w, h);
        x += (w - side) / 2;
        y += (h - side) / 2;
        Bitmap square = Bitmap.createBitmap(src, x, y, side, side);
        int size = Math.min(600, side);
        Bitmap scaled = size == side ? square : Bitmap.createScaledBitmap(square, size, size, true);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        scaled.compress(Bitmap.CompressFormat.JPEG, 90, out);
        return out.toByteArray();
    }

    private static byte[] tag(String title, String artist, String album, byte[] jpeg) throws IOException {
        ByteArrayOutputStream frames = new ByteArrayOutputStream();
        textFrame(frames, "TIT2", title);
        textFrame(frames, "TPE1", artist);
        if (album != null && !album.isEmpty()) textFrame(frames, "TALB", album);

        ByteArrayOutputStream comm = new ByteArrayOutputStream();
        comm.write(1); // UTF-16
        comm.write("eng".getBytes(StandardCharsets.ISO_8859_1));
        comm.write(utf16(""));
        comm.write(new byte[] { 0, 0 });
        comm.write(utf16("Mantify"));
        frame(frames, "COMM", comm.toByteArray());

        if (jpeg != null && jpeg.length > 0) {
            ByteArrayOutputStream pic = new ByteArrayOutputStream();
            pic.write(0); // Latin-1 description
            pic.write("image/jpeg".getBytes(StandardCharsets.ISO_8859_1));
            pic.write(0);
            pic.write(3); // front cover
            pic.write("Album cover".getBytes(StandardCharsets.ISO_8859_1));
            pic.write(0);
            pic.write(jpeg);
            frame(frames, "APIC", pic.toByteArray());
        }

        byte[] body = frames.toByteArray();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(new byte[] { 'I', 'D', '3', 3, 0, 0 });
        int size = body.length;
        out.write(new byte[] { (byte) ((size >> 21) & 0x7f), (byte) ((size >> 14) & 0x7f), (byte) ((size >> 7) & 0x7f), (byte) (size & 0x7f) });
        out.write(body);
        return out.toByteArray();
    }

    private static void textFrame(ByteArrayOutputStream frames, String id, String text) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        b.write(1); // UTF-16 with byte-order mark
        b.write(utf16(text == null ? "" : text));
        frame(frames, id, b.toByteArray());
    }

    private static void frame(ByteArrayOutputStream frames, String id, byte[] data) throws IOException {
        frames.write(id.getBytes(StandardCharsets.ISO_8859_1));
        int n = data.length;
        frames.write(new byte[] { (byte) (n >>> 24), (byte) (n >>> 16), (byte) (n >>> 8), (byte) n, 0, 0 });
        frames.write(data);
    }

    private static byte[] utf16(String s) {
        byte[] text = s.getBytes(StandardCharsets.UTF_16LE);
        byte[] out = new byte[text.length + 2];
        out[0] = (byte) 0xff;
        out[1] = (byte) 0xfe;
        System.arraycopy(text, 0, out, 2, text.length);
        return out;
    }

    private static long syncsafe(byte[] b, int at) {
        return ((long) (b[at] & 0x7f) << 21) | ((b[at + 1] & 0x7f) << 14) | ((b[at + 2] & 0x7f) << 7) | (b[at + 3] & 0x7f);
    }

    private static int readFully(InputStream in, byte[] buf) throws IOException {
        int got = 0;
        while (got < buf.length) {
            int r = in.read(buf, got, buf.length - got);
            if (r < 0) break;
            got += r;
        }
        return got;
    }

    private static void skipFully(InputStream in, long n) throws IOException {
        while (n > 0) {
            long s = in.skip(n);
            if (s <= 0) {
                if (in.read() < 0) return;
                s = 1;
            }
            n -= s;
        }
    }
}
