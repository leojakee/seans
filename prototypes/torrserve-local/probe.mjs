import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createConnection, createServer as createPeerServer } from 'node:net';

const fixture = await readFile(process.argv[2]);
const base = 'http://127.0.0.1:8092';
const names = ['S01E01.mp4', 'S01E02.mp4', 'S01E03.mp4'];
const pieceSize = 32 * 1024;
const blocks = Buffer.concat(names.map(() => fixture));
const pieces = [];
for (let offset = 0; offset < blocks.length; offset += pieceSize) {
    pieces.push(createHash('sha1').update(blocks.subarray(offset, offset + pieceSize)).digest());
}

function encode(value) {
    if (Number.isInteger(value)) return Buffer.from('i' + value + 'e');
    if (typeof value === 'string' || Buffer.isBuffer(value)) {
        const bytes = Buffer.from(value);
        return Buffer.concat([Buffer.from(bytes.length + ':'), bytes]);
    }
    if (Array.isArray(value)) return Buffer.concat([Buffer.from('l'), ...value.map(encode), Buffer.from('e')]);
    return Buffer.concat([Buffer.from('d'), ...Object.keys(value).sort().flatMap(key => [encode(key), encode(value[key])]), Buffer.from('e')]);
}

const info = {
    name: 'Seans-QA-Peer',
    private: 1,
    'piece length': pieceSize,
    pieces: Buffer.concat(pieces),
    files: names.map(name => ({ path: [name], length: fixture.length })),
};
const tracker = base + '/announce';
const peerPort = 8093;
const torrent = encode({ announce: tracker, info });
const hash = createHash('sha1').update(encode(info)).digest('hex');

const peerId = Buffer.from('-SQ0001-012345678901');
const sockets = new Set();
const bitfield = Buffer.alloc(Math.ceil(pieces.length / 8));
for (let i = 0; i < pieces.length; i++) bitfield[i >> 3] |= 128 >> (i & 7);

const handshakeHeader = Buffer.concat([Buffer.from([19]), Buffer.from('BitTorrent protocol'),
    Buffer.alloc(8), Buffer.from(hash, 'hex'), peerId]);
function attachPeer(socket, outgoing = false) {
    if (process.argv.includes("--verbose")) console.log("Local peer connected");
    sockets.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
    socket.setTimeout(30_000, () => socket.destroy());
    let pending = Buffer.alloc(0);
    let handshake = false;
    if (outgoing) socket.once('connect', () => socket.write(handshakeHeader));
    const message = (id, payload = Buffer.alloc(0)) => {
        const head = Buffer.alloc(5);
        head.writeUInt32BE(payload.length + 1);
        head[4] = id;
        socket.write(Buffer.concat([head, payload]));
    };
    socket.on('data', data => {
        pending = Buffer.concat([pending, data]);
        if (!handshake) {
            if (pending.length < 68) return;
            const header = pending.subarray(0, 68);
            pending = pending.subarray(68);
            if (header[0] !== 19 || header.toString('ascii', 1, 20) !== 'BitTorrent protocol'
                    || header.subarray(28, 48).toString('hex') !== hash) {
                if (process.argv.includes('--verbose')) console.log('Peer handshake was not plaintext for this fixture');
                socket.destroy();
                return;
            }
            if (!outgoing) socket.write(handshakeHeader);
            message(5, bitfield);
            handshake = true;
        }
        while (pending.length >= 4) {
            const size = pending.readUInt32BE();
            if (size > 65536) { socket.destroy(); return; }
            if (pending.length < 4 + size) return;
            const payload = pending.subarray(4, 4 + size);
            pending = pending.subarray(4 + size);
            if (payload[0] === 2) message(1);
            if (payload[0] !== 6 || size !== 13) continue;
            const index = payload.readUInt32BE(1);
            const begin = payload.readUInt32BE(5);
            const length = payload.readUInt32BE(9);
            const offset = index * pieceSize + begin;
            if (index >= pieces.length || !length || length > 16384 || begin + length > pieceSize
                    || offset + length > blocks.length) continue;
            if (process.argv.includes("--verbose")) console.log("Piece request", index, begin, length);
            message(7, Buffer.concat([payload.subarray(1, 9), blocks.subarray(offset, offset + length)]));
        }
    });
}
const peer = createPeerServer(socket => attachPeer(socket));
await new Promise((resolve, reject) => peer.once('error', reject).listen(peerPort, '127.0.0.1', resolve));

const seed = createServer((req, res) => {
    if (process.argv.includes("--verbose")) console.log(req.method, req.url, req.headers.range || "");
    if (req.url === '/fixture.torrent') {
        res.writeHead(200, { 'Content-Type': 'application/x-bittorrent', 'Content-Length': torrent.length }).end(torrent);
        return;
    }
    if (req.url?.startsWith('/announce?')) {
        const endpoint = Buffer.from([127, 0, 0, 1, peerPort >> 8, peerPort & 255]);
        res.writeHead(200, { 'Content-Type': 'text/plain' }).end(encode({ interval: 30, peers: endpoint }));
        return;
    }
    res.writeHead(404).end();
});
await new Promise((resolve, reject) => seed.once('error', reject).listen(8092, '127.0.0.1', resolve));
console.log('Fixture magnet: magnet:?xt=urn:btih:' + hash);

async function stream(params, headers) {
    const url = new URL('http://127.0.0.1:8090/stream/fixture.mp4');
    url.search = new URLSearchParams(params);
    return fetch(url, { headers, signal: AbortSignal.timeout(25000) });
}

try {
    if (!process.argv.includes('--serve-only')) {
        const localTorrent = base + '/fixture.torrent';
        const metadata = await stream({ link: localTorrent, stat: '' });
        assert.equal(metadata.status, 200, await metadata.clone().text());
        const result = await metadata.json();
        assert.equal(result.hash, hash);
        assert.deepEqual(result.file_stats.map(entry => entry.path.split('/').at(-1)), names);
        const magnet = 'magnet:?xt=urn:btih:' + hash;
        const byMagnet = await stream({ link: magnet, stat: '' });
        assert.equal(byMagnet.status, 200);
        assert.deepEqual((await byMagnet.json()).file_stats, result.file_stats);
        console.log('TorrServer returned three files for the registered magnet.');
        if (!process.argv.includes('--metadata-only')) {
            const selected = result.file_stats[1];
            attachPeer(createConnection({ host: '127.0.0.1', port: 1337 }), true);
            const video = await stream({ link: hash, index: selected.id, play: '' });
            assert.equal(video.status, 200);
            assert.deepEqual(Buffer.from(await video.arrayBuffer()), fixture);
            const start = Math.floor(fixture.length / 2);
            const range = await stream({ link: hash, index: selected.id, play: '' },
                { Range: 'bytes=' + start + '-' + (start + 1023) });
            assert.equal(range.status, 206);
            assert.deepEqual(Buffer.from(await range.arrayBuffer()), fixture.subarray(start, start + 1024));
            console.log('TorrServer streamed the selected episode and its seek range byte for byte.');
            if (process.argv.includes('--hold')) {
                console.log('Holding local seed open for Android playback.');
                await new Promise(resolve => seed.once('close', resolve));
            }
        }
    } else {
        await new Promise(resolve => seed.once('close', resolve));
    }
} finally {
    seed.close();
    for (const socket of sockets) socket.destroy();
    peer.close();
}
