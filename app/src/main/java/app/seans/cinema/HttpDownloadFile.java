package app.seans.cinema;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.function.BooleanSupplier;
import java.nio.charset.StandardCharsets;

/** Durable files for one task in an app-private directory. */
final class HttpDownloadFile {
    private static final int FORMAT = 1;
    private static final int SOURCE_KEY_BYTES = 32;
    private final Path directory;

    HttpDownloadFile(Path directory) {
        this.directory = directory;
    }

    static final class Busy extends IOException {
        Busy() { super("Загрузка ещё выполняется."); }
    }

    void delete() throws IOException {
        Files.createDirectories(directory);
        try (FileChannel channel = FileChannel.open(directory.resolve("transfer.lock"),
                StandardOpenOption.CREATE, StandardOpenOption.WRITE);
             FileLock lock = channel.tryLock()) {
            if (lock == null) throw new Busy();
            for (String name : new String[]{"video.part", "video.mp4", "checkpoint", "checkpoint.tmp"})
                Files.deleteIfExists(directory.resolve(name));
        } catch (OverlappingFileLockException e) {
            throw new Busy();
        }
    }

    HttpTransfer.Checkpoint run(URI source, long maxBytes, HttpTransfer.Progress progress) throws IOException {
        return run(source,maxBytes,progress,()->false);
    }

    HttpTransfer.Checkpoint run(URI source, long maxBytes, HttpTransfer.Progress progress,
                                BooleanSupplier stopped) throws IOException {
        Files.createDirectories(directory);
        Path partial = directory.resolve("video.part");
        Path finished = directory.resolve("video.mp4");
        Path state = directory.resolve("checkpoint");
        byte[] sourceKey = sourceKey(source);
        try (FileChannel channel = FileChannel.open(directory.resolve("transfer.lock"),
                StandardOpenOption.CREATE, StandardOpenOption.WRITE);
             FileLock lock = channel.tryLock()) {
            if (lock == null) throw new Busy();
            HttpTransfer.Checkpoint checkpoint = read(state, sourceKey, maxBytes);
            if (checkpoint != null && checkpoint.bytes == checkpoint.total) {
                if (!Files.exists(finished)) publish(partial, finished, checkpoint.total);
                if (Files.size(finished) != checkpoint.total) throw new HttpTransfer.RestartRequired();
                return checkpoint;
            }
            if (Files.exists(finished)) throw new HttpTransfer.RestartRequired();
            // Without a validator, a paused response can only be restarted from the beginning.
            if (checkpoint != null && !HttpTransfer.strong(checkpoint.etag)) checkpoint = null;
            HttpTransfer.Checkpoint result = HttpTransfer.transfer(source, partial.toFile(),
                    checkpoint, maxBytes, update -> {
                        write(state, sourceKey, update);
                        return progress.save(update);
                    }, stopped);
            if (result.bytes == result.total) publish(partial, finished, result.total);
            return result;
        } catch (OverlappingFileLockException e) {
            throw new Busy();
        }
    }

    private static void publish(Path partial, Path finished, long expected) throws IOException {
        if (!Files.exists(partial) || Files.size(partial) != expected) throw new HttpTransfer.RestartRequired();
        Files.move(partial, finished, StandardCopyOption.ATOMIC_MOVE);
    }

    private static HttpTransfer.Checkpoint read(Path state, byte[] sourceKey, long maxBytes) throws IOException {
        if (!Files.exists(state)) return null;
        try (DataInputStream input = new DataInputStream(Files.newInputStream(state))) {
            if (input.readInt() != FORMAT) throw new HttpTransfer.RestartRequired();
            byte[] storedKey = new byte[SOURCE_KEY_BYTES];
            input.readFully(storedKey);
            if (!Arrays.equals(storedKey, sourceKey)) throw new HttpTransfer.RestartRequired();
            long bytes = input.readLong();
            long total = input.readLong();
            String etag = input.readUTF();
            if (bytes <= 0 || bytes > total || total > maxBytes || input.read() != -1)
                throw new HttpTransfer.RestartRequired();
            return new HttpTransfer.Checkpoint(bytes, etag.isEmpty() ? null : etag, total);
        } catch (java.io.EOFException | java.io.UTFDataFormatException e) {
            throw new HttpTransfer.RestartRequired();
        }
    }

    private static void write(Path state, byte[] sourceKey, HttpTransfer.Checkpoint checkpoint) throws IOException {
        Path temp = state.resolveSibling("checkpoint.tmp");
        try {
            try (FileOutputStream file = new FileOutputStream(temp.toFile());
                 DataOutputStream output = new DataOutputStream(file)) {
                output.writeInt(FORMAT);
                output.write(sourceKey);
                output.writeLong(checkpoint.bytes);
                output.writeLong(checkpoint.total);
                output.writeUTF(checkpoint.etag == null ? "" : checkpoint.etag);
                output.flush();
                file.getFD().sync();
            }
            Files.move(temp, state, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    private static byte[] sourceKey(URI source) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(source.toASCIIString().getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
