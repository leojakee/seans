import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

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
    name: 'Seans-QA',
    private: 1,
    'piece length': pieceSize,
    pieces: Buffer.concat(pieces),
    files: names.map(name => ({ path: [name], length: fixture.length })),
};
const torrent = encode({ info, 'url-list': [base + '/'] });
const hash = createHash('sha1').update(encode(info)).digest('hex');

const seed = createServer((req, res) => {
    if (req.url === '/fixture.torrent') {
        res.writeHead(200, { 'Content-Type': 'application/x-bittorrent', 'Content-Length': torrent.length }).end(torrent);
        return;
    }
    if (!names.some(name => req.url === '/Seans-QA/' + name)) {
        res.writeHead(404).end();
        return;
    }
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), fixture.length - 1) : fixture.length - 1;
    if (start > end) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + fixture.length }).end();
        return;
    }
    const headers = { 'Content-Type': 'video/mp4', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' };
    if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + fixture.length;
    res.writeHead(range ? 206 : 200, headers);
    res.end(req.method === 'HEAD' ? undefined : fixture.subarray(start, end + 1));
});
await new Promise((resolve, reject) => seed.once('error', reject).listen(8092, '127.0.0.1', resolve));
console.log('Fixture magnet: magnet:?xt=urn:btih:' + hash);

async function stream(params) {
    const url = new URL('http://127.0.0.1:8090/stream/fixture.mp4');
    url.search = new URLSearchParams(params);
    return fetch(url, { signal: AbortSignal.timeout(25000) });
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
            const video = await stream({ link: hash, index: selected.id, play: '' });
            assert.equal(video.status, 200);
            assert.deepEqual(Buffer.from(await video.arrayBuffer()), fixture);
            console.log('TorrServer streamed the selected episode byte for byte.');
        }
    } else {
        await new Promise(resolve => seed.once('close', resolve));
    }
} finally {
    seed.close();
}
