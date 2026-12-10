package app.seans.cinema;

import com.frostwire.jlibtorrent.AnnounceEntry;
import com.frostwire.jlibtorrent.FileStorage;
import com.frostwire.jlibtorrent.Priority;
import com.frostwire.jlibtorrent.SessionManager;
import com.frostwire.jlibtorrent.SessionParams;
import com.frostwire.jlibtorrent.SettingsPack;
import com.frostwire.jlibtorrent.TorrentFlags;
import com.frostwire.jlibtorrent.TorrentHandle;
import com.frostwire.jlibtorrent.TorrentInfo;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * «Сеанс Торрент»: the torrent engine built into the app (libtorrent through FrostWire jlibtorrent).
 *
 * It reads a torrent's file list from a magnet link and serves one file over HTTP on 127.0.0.1 with byte ranges,
 * so the player streams a release while it downloads. Only the pieces just ahead of what the player reads are
 * fetched, with deadlines on the nearest ones; a seek moves that window. Downloaded data lives in a cache folder and
 * is deleted when nothing has read the release for a few minutes, when another release starts, and on every launch.
 *
 * The class uses only plain Java so it can be checked on a desktop JVM as well.
 */
final class TorrentEngine {
    static final String NAME = "Сеанс Торрент";

    /** The torrent's file list did not arrive in time: no peers answered. */
    static final class NoPeersException extends IOException {
        NoPeersException() { super("Раздача не отвечает: не нашлось участников. Выберите другую раздачу."); }
    }

    /** One entry of a torrent's file list. */
    static final class Entry {
        final int index;
        final String path;
        final long length;
        Entry(int index, String path, long length) { this.index = index; this.path = path; this.length = length; }
    }

    /** Bytes to fetch ahead of each reader; the window moves with playback and seeks. */
    private static final long AHEAD_BYTES = 96L << 20;
    /** The nearest pieces get deadlines so they arrive first and in order. */
    private static final int URGENT_PIECES = 6;
    /** A release nobody reads is removed with its data after this long. */
    private static final long IDLE_MS = 3 * 60_000L;
    /** A reader that waits this long for one piece gives up, and the player shows its error. */
    private static final long STALL_MS = 3 * 60_000L;
    /** The engine refuses to start a release when the cache folder has less free space than this. */
    private static final long MIN_FREE_BYTES = 400L << 20;
    private static final int CHUNK = 256 * 1024;

    private static TorrentEngine instance;

    /** Starts the engine on first use. root: a cache folder only the engine writes to. */
    static synchronized TorrentEngine get(File root) throws IOException {
        if (instance == null) {
            try {
                instance = new TorrentEngine(root);
            } catch (LinkageError e) {
                throw new IOException("Торрент-движок не запустился на этом устройстве.", e);
            }
        }
        return instance;
    }

    private final File data;
    private final File metadata;
    private final SessionManager session = new SessionManager();
    private final ServerSocket server;
    private final ExecutorService connections = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "seans-torrent-http");
        thread.setDaemon(true);
        return thread;
    });
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(runnable -> {
        Thread thread = new Thread(runnable, "seans-torrent-timer");
        thread.setDaemon(true);
        return thread;
    });
    /** Torrent metadata by info hash (lower-case hex), read from peers once and reused for streaming. */
    private final Map<String, byte[]> torrents = new ConcurrentHashMap<>();
    /** The magnet link each hash came from: its trackers help to find peers again. */
    private final Map<String, String> magnets = new ConcurrentHashMap<>();
    /** Releases being streamed, by hash. */
    private final Map<String, Active> active = new ConcurrentHashMap<>();

    private TorrentEngine(File root) throws IOException {
        data = new File(root, "data");
        metadata = new File(root, "metadata");
        deleteTree(data);
        if (!data.mkdirs() && !data.isDirectory()) throw new IOException("Нет доступа к папке торрентов.");
        if (!metadata.mkdirs() && !metadata.isDirectory()) throw new IOException("Нет доступа к папке торрентов.");
        session.start(new SessionParams(settings()));
        server = new ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"));
        Thread acceptor = new Thread(this::accept, "seans-torrent-accept");
        acceptor.setDaemon(true);
        acceptor.start();
        timer.scheduleWithFixedDelay(this::removeIdle, 30, 30, TimeUnit.SECONDS);
    }

    private static SettingsPack settings() {
        SettingsPack settings = new SettingsPack();
        settings.setString(com.frostwire.jlibtorrent.swig.settings_pack.string_types.listen_interfaces.swigValue(),
                "0.0.0.0:0,[::]:0");
        settings.setString(com.frostwire.jlibtorrent.swig.settings_pack.string_types.user_agent.swigValue(),
                "Seans/libtorrent");
        settings.setEnableDht(true);
        settings.setEnableLsd(true);
        settings.setDhtBootstrapNodes("dht.libtorrent.org:25401,router.bittorrent.com:6881,"
                + "router.utorrent.com:6881,dht.transmissionbt.com:6881");
        settings.connectionsLimit(200);
        settings.activeDownloads(4);
        settings.activeSeeds(0);
        settings.setMaxMetadataSize(16 << 20);
        return settings;
    }

    /** Port of the local HTTP server; streams are http://127.0.0.1:port/stream/hash/index. */
    int port() { return server.getLocalPort(); }

    String streamUrl(String hash, int index) {
        return "http://127.0.0.1:" + port() + "/stream/" + hash.toLowerCase(Locale.ROOT) + "/" + index;
    }

    /** The torrent's file list. waitMs: how long to wait for peers to send it. */
    List<Entry> files(String magnet, int waitMs) throws IOException {
        String hash = hashOf(magnet);
        if (hash == null) throw new IOException("Не удалось прочитать ссылку на раздачу.");
        magnets.put(hash, magnet);
        TorrentInfo info = new TorrentInfo(torrent(hash, magnet, waitMs));
        FileStorage storage = info.files();
        List<Entry> entries = new ArrayList<>();
        for (int i = 0; i < storage.numFiles(); i++)
            entries.add(new Entry(i, storage.filePath(i), storage.fileSize(i)));
        return entries;
    }

    String hashFor(String magnet) { return hashOf(magnet); }

    private byte[] torrent(String hash, String magnet, int waitMs) throws IOException {
        byte[] known = torrents.get(hash);
        if (known != null) return known;
        File saved = new File(metadata, hash + ".torrent");
        if (saved.isFile()) {
            byte[] bytes = readFile(saved);
            try {
                if (new TorrentInfo(bytes).infoHashV1().toHex().equalsIgnoreCase(hash)) {
                    torrents.put(hash, bytes);
                    return bytes;
                }
            } catch (RuntimeException ignored) { }
        }
        if (session.isPaused()) session.resume();
        byte[] bytes = session.fetchMagnet(magnet, Math.max(5, waitMs / 1000), data);
        if (bytes == null) throw new NoPeersException();
        TorrentInfo info = new TorrentInfo(bytes);
        if (!info.infoHashV1().toHex().equalsIgnoreCase(hash)) throw new IOException("Раздача прислала чужие данные.");
        torrents.put(hash, bytes);
        try (OutputStream out = new FileOutputStream(saved)) { out.write(bytes); } catch (IOException ignored) { }
        return bytes;
    }

    // ---------------------------------------------------------------- releases being streamed

    private static final class Reader {
        volatile long position;
        volatile int piece = -1;
    }

    private final class Active {
        final String hash;
        final TorrentInfo info;
        final TorrentHandle handle;
        final Set<Integer> files = ConcurrentHashMap.newKeySet();
        final Set<Reader> readers = ConcurrentHashMap.newKeySet();
        volatile long lastUse = System.currentTimeMillis();

        Active(String hash, TorrentInfo info, TorrentHandle handle) {
            this.hash = hash;
            this.info = info;
            this.handle = handle;
        }

        int pieceAt(long absolute) { return (int) Math.min(info.numPieces() - 1, absolute / info.pieceLength()); }

        /** Fetch the window ahead of every reader; deadlines on the nearest pieces keep playback going. */
        synchronized void prioritize() {
            if (!handle.isValid()) return;
            Priority[] priorities = new Priority[info.numPieces()];
            Arrays.fill(priorities, Priority.IGNORE);
            FileStorage storage = info.files();
            handle.clearPieceDeadlines();
            for (Reader reader : readers) {
                int file = -1;
                for (int index : files) {
                    long start = storage.fileOffset(index);
                    if (reader.position >= start && reader.position < start + storage.fileSize(index)) file = index;
                }
                if (file < 0) continue;
                long fileEnd = storage.fileOffset(file) + storage.fileSize(file) - 1;
                int first = pieceAt(reader.position);
                int last = pieceAt(Math.min(fileEnd, reader.position + AHEAD_BYTES));
                last = Math.max(last, Math.min(pieceAt(fileEnd), first + 8));
                for (int piece = first; piece <= last; piece++) {
                    boolean urgent = piece < first + URGENT_PIECES;
                    if (priorities[piece] != Priority.SEVEN) priorities[piece] = urgent ? Priority.SEVEN : Priority.FOUR;
                    if (urgent && !handle.havePiece(piece)) handle.setPieceDeadline(piece, (piece - first) * 300);
                }
            }
            handle.prioritizePieces(priorities);
        }
    }

    private Active activate(String hash, int index) throws IOException {
        Active current = active.get(hash);
        if (current == null) {
            synchronized (this) {
                current = active.get(hash);
                if (current == null) current = start(hash);
            }
        }
        if (index < 0 || index >= current.info.numFiles()) throw new IOException("В раздаче нет такого файла.");
        if (current.files.add(index)) current.handle.filePriority(index, Priority.FOUR);
        current.lastUse = System.currentTimeMillis();
        return current;
    }

    private Active start(String hash) throws IOException {
        for (Active other : new ArrayList<>(active.values()))
            if (other.readers.isEmpty()) remove(other);
        if (data.getUsableSpace() < MIN_FREE_BYTES)
            throw new IOException("На устройстве почти нет места для раздачи. Освободите память и повторите.");
        String magnet = magnets.getOrDefault(hash, "magnet:?xt=urn:btih:" + hash);
        TorrentInfo info = new TorrentInfo(torrent(hash, magnet, 60_000));
        if (session.isPaused()) session.resume();
        Priority[] files = new Priority[info.numFiles()];
        Arrays.fill(files, Priority.IGNORE);
        session.download(info, data, null, files, null, TorrentFlags.PAUSED);
        TorrentHandle handle = null;
        long deadline = System.currentTimeMillis() + 10_000;
        while (System.currentTimeMillis() < deadline) {
            handle = session.find(info.infoHashV1());
            if (handle != null && handle.isValid()) break;
            sleep(50);
        }
        if (handle == null || !handle.isValid()) throw new IOException("Торрент-движок не принял раздачу.");
        for (String tracker : trackers(magnet)) {
            try { handle.addTracker(new AnnounceEntry(tracker)); } catch (RuntimeException ignored) { }
        }
        handle.unsetFlags(TorrentFlags.AUTO_MANAGED);
        Priority[] pieces = new Priority[info.numPieces()];
        Arrays.fill(pieces, Priority.IGNORE);
        handle.prioritizePieces(pieces);
        handle.resume();
        Active created = new Active(hash, info, handle);
        active.put(hash, created);
        return created;
    }

    private void remove(Active release) {
        active.remove(release.hash, release);
        try {
            if (release.handle.isValid()) session.remove(release.handle, com.frostwire.jlibtorrent.SessionHandle.DELETE_FILES);
        } catch (RuntimeException ignored) { }
    }

    private void removeIdle() {
        try {
            long now = System.currentTimeMillis();
            for (Active release : new ArrayList<>(active.values()))
                if (release.readers.isEmpty() && now - release.lastUse > IDLE_MS) remove(release);
            if (active.isEmpty() && !session.isPaused()) session.pause();
        } catch (Throwable ignored) { }
    }

    // ---------------------------------------------------------------- HTTP

    private void accept() {
        while (!server.isClosed()) {
            try {
                Socket socket = server.accept();
                connections.execute(() -> serve(socket));
            } catch (IOException e) {
                if (server.isClosed()) return;
            }
        }
    }

    private void serve(Socket socket) {
        try (Socket client = socket) {
            client.setSoTimeout(15_000);
            InputStream in = client.getInputStream();
            String head = readHead(in);
            if (head == null) return;
            String[] lines = head.split("\r\n");
            String[] request = lines[0].split(" ");
            OutputStream out = client.getOutputStream();
            if (request.length < 2 || !(request[0].equals("GET") || request[0].equals("HEAD"))) {
                respond(out, "405 Method Not Allowed", "");
                return;
            }
            String path = request[1].split("\\?", 2)[0];
            if (path.equals("/echo")) {
                respond(out, "200 OK", NAME);
                return;
            }
            String[] parts = path.split("/");
            if (parts.length != 4 || !parts[1].equals("stream") || !parts[2].matches("[a-f0-9]{40}") || !parts[3].matches("\\d{1,6}")) {
                respond(out, "404 Not Found", "");
                return;
            }
            String range = null;
            for (int i = 1; i < lines.length; i++) {
                int colon = lines[i].indexOf(':');
                if (colon > 0 && lines[i].substring(0, colon).trim().equalsIgnoreCase("range"))
                    range = lines[i].substring(colon + 1).trim();
            }
            Active release;
            try {
                release = activate(parts[2], Integer.parseInt(parts[3]));
            } catch (IOException e) {
                respond(out, "503 Service Unavailable", e.getMessage() == null ? "" : e.getMessage());
                return;
            }
            stream(release, Integer.parseInt(parts[3]), request[0].equals("HEAD"), range, client, in, out);
        } catch (IOException | RuntimeException ignored) { }
    }

    private void stream(Active release, int index, boolean headOnly, String range, Socket client, InputStream in,
                        OutputStream out) throws IOException {
        FileStorage storage = release.info.files();
        long size = storage.fileSize(index);
        long offset = storage.fileOffset(index);
        long start = 0, end = size - 1;
        boolean partial = false;
        if (range != null) {
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("bytes=(\\d*)-(\\d*)").matcher(range);
            if (m.matches() && !(m.group(1).isEmpty() && m.group(2).isEmpty())) {
                if (m.group(1).isEmpty()) {
                    start = Math.max(0, size - Long.parseLong(m.group(2)));
                } else {
                    start = Long.parseLong(m.group(1));
                    if (!m.group(2).isEmpty()) end = Math.min(end, Long.parseLong(m.group(2)));
                }
                partial = true;
            }
        }
        if (size == 0 || start > end || start >= size) {
            out.write(("HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */" + size
                    + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.flush();
            return;
        }
        String name = storage.fileName(index);
        StringBuilder headers = new StringBuilder("HTTP/1.1 ").append(partial ? "206 Partial Content" : "200 OK")
                .append("\r\nContent-Type: ").append(mime(name))
                .append("\r\nAccept-Ranges: bytes\r\nContent-Length: ").append(end - start + 1);
        if (partial) headers.append("\r\nContent-Range: bytes ").append(start).append('-').append(end).append('/').append(size);
        headers.append("\r\nConnection: close\r\n\r\n");
        out.write(headers.toString().getBytes(StandardCharsets.US_ASCII));
        out.flush();
        if (headOnly) return;

        Reader reader = new Reader();
        reader.position = offset + start;
        release.readers.add(reader);
        File file = new File(data, storage.filePath(index));
        RandomAccessFile input = null;
        byte[] buffer = new byte[CHUNK];
        client.setSoTimeout(100);
        try {
            long position = start;
            while (position <= end) {
                long absolute = offset + position;
                int piece = release.pieceAt(absolute);
                reader.position = absolute;
                if (piece != reader.piece) {
                    reader.piece = piece;
                    release.prioritize();
                }
                long waited = System.currentTimeMillis();
                while (!release.handle.havePiece(piece)) {
                    if (!release.handle.isValid() || closed(in)) return;
                    if (System.currentTimeMillis() - waited > STALL_MS) return;
                }
                release.lastUse = System.currentTimeMillis();
                if (input == null) input = new RandomAccessFile(file, "r");
                long pieceEnd = (long) (piece + 1) * release.info.pieceLength() - offset;
                int length = (int) Math.min(CHUNK, Math.min(end + 1, pieceEnd) - position);
                input.seek(position);
                input.readFully(buffer, 0, length);
                out.write(buffer, 0, length);
                position += length;
            }
            out.flush();
        } finally {
            release.readers.remove(reader);
            release.lastUse = System.currentTimeMillis();
            if (input != null) input.close();
        }
    }

    /** Waits up to the socket's short timeout; true when the player closed the connection (for example on a seek). */
    private static boolean closed(InputStream in) {
        try {
            return in.read() < 0;
        } catch (SocketTimeoutException e) {
            return false;
        } catch (IOException e) {
            return true;
        }
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        int matched = 0;
        while (head.size() < 16_384) {
            int b = in.read();
            if (b < 0) return null;
            head.write(b);
            matched = (b == '\r' || b == '\n') ? (matched == 0 && b == '\n' ? 0 : matched + 1) : 0;
            if (matched == 4) return head.toString("ISO-8859-1");
        }
        return null;
    }

    private static void respond(OutputStream out, String status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        out.write(("HTTP/1.1 " + status + "\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: "
                + bytes.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        out.write(bytes);
        out.flush();
    }

    private static String mime(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".mkv")) return "video/x-matroska";
        if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
        if (lower.endsWith(".webm")) return "video/webm";
        if (lower.endsWith(".avi")) return "video/x-msvideo";
        if (lower.endsWith(".mov")) return "video/quicktime";
        if (lower.endsWith(".ts") || lower.endsWith(".m2ts")) return "video/mp2t";
        if (lower.endsWith(".mpg") || lower.endsWith(".mpeg")) return "video/mpeg";
        return "application/octet-stream";
    }

    // ---------------------------------------------------------------- helpers

    /** Lower-case hex info hash of a magnet link (hex or base32 form), or null. */
    static String hashOf(String magnet) {
        if (magnet == null) return null;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("(?i)[?&]xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})(?=&|$)").matcher(magnet);
        if (!m.find()) return null;
        String value = m.group(1);
        if (value.length() == 40) return value.toLowerCase(Locale.ROOT);
        StringBuilder hex = new StringBuilder();
        long bits = 0;
        int count = 0;
        for (char c : value.toUpperCase(Locale.ROOT).toCharArray()) {
            bits = (bits << 5) | (c >= 'A' ? c - 'A' : c - '2' + 26);
            count += 5;
            if (count >= 8) {
                count -= 8;
                hex.append(String.format(Locale.ROOT, "%02x", (bits >> count) & 0xff));
            }
        }
        return hex.toString();
    }

    private static List<String> trackers(String magnet) {
        List<String> trackers = new ArrayList<>();
        int query = magnet.indexOf('?');
        if (query < 0) return trackers;
        for (String pair : magnet.substring(query + 1).split("&")) {
            if (!pair.startsWith("tr=")) continue;
            try {
                String url = URLDecoder.decode(pair.substring(3), "UTF-8");
                if (url.matches("(?i)(https?|udp)://\\S+") && trackers.size() < 30) trackers.add(url);
            } catch (IllegalArgumentException | java.io.UnsupportedEncodingException ignored) { }
        }
        return trackers;
    }

    private static byte[] readFile(File file) throws IOException {
        try (InputStream in = new java.io.FileInputStream(file)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[65536];
            int count;
            while ((count = in.read(buffer)) > 0) {
                out.write(buffer, 0, count);
                if (out.size() > 32 << 20) throw new IOException("Слишком большой торрент-файл.");
            }
            return out.toByteArray();
        }
    }

    private static void deleteTree(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteTree(child);
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    private static void sleep(long ms) throws InterruptedIOException {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new InterruptedIOException();
        }
    }

    /** Test hook: the hash of a torrent already known, as the JVM check feeds metadata directly. */
    void remember(byte[] torrent, String magnet) {
        String hash = new TorrentInfo(torrent).infoHashV1().toHex().toLowerCase(Locale.ROOT);
        torrents.put(hash, torrent);
        magnets.put(hash, magnet);
    }

    /** Test hook: connect a known peer to a release being streamed. */
    void connectPeer(String hash, String host, int port) {
        Active release = active.get(hash);
        if (release != null && release.handle.isValid())
            release.handle.swig().connect_peer(new com.frostwire.jlibtorrent.TcpEndpoint(host, port).swig());
    }
}
