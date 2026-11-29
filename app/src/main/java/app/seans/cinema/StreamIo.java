package app.seans.cinema;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Bounded stream I/O using APIs available on Android 8. */
final class StreamIo {
    private StreamIo() {}

    static String readUtf8(InputStream input, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        copy(input, out, maxBytes);
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    static long copy(InputStream input, OutputStream output, long maxBytes) throws IOException {
        byte[] buffer = new byte[8192];
        long copied = 0;
        int read;
        while ((read = input.read(buffer)) != -1) {
            if (read > maxBytes - copied) throw new LimitExceededException();
            output.write(buffer, 0, read);
            copied += read;
        }
        return copied;
    }

    static final class LimitExceededException extends IOException {
        LimitExceededException() { super("Превышен допустимый размер файла."); }
    }
}
