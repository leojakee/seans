const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = readFileSync(join(__dirname, '../app/src/main/assets/sources.js'), 'utf8');
const start = source.indexOf('function torrentEpisodeEntries(');
const end = source.indexOf('let torrentContinuation', start);
const { torrentEpisodeEntries, nextTorrentEntry } = vm.runInNewContext(
    source.slice(start, end) + '\n({ torrentEpisodeEntries, nextTorrentEntry })'
);
const entries = (...paths) => torrentEpisodeEntries(paths.map((path, id) => ({ id, path })));

test('torrent recognizes seasons and keeps range files available for manual selection', () => {
    const rows = entries('S01E02-1080p.mp4', 'Season 2/2x03.mkv', 'S01E04-E05.mkv', 'Extras.mkv');
    const byName = name => rows.find(row => row.name === name);
    assert.equal(byName('S01E02-1080p.mp4').episode, 2);
    assert.equal(byName('2x03.mkv').season, 2);
    assert.equal(byName('S01E04-E05.mkv').episode, null);
    assert.equal(byName('Extras.mkv').season, null);
});

test('torrent advances within the selected release and crosses consecutive seasons', () => {
    const rows = entries('S01E01.mp4', 'S01E02.mp4', 'S02E01.mp4');
    assert.equal(nextTorrentEntry(rows, rows[0]).file.id, 1);
    assert.equal(nextTorrentEntry(rows, rows[1]).file.id, 2);
    assert.equal(nextTorrentEntry(rows, rows[2]), null);
});

test('torrent does not skip gaps or choose between duplicate episodes', () => {
    let rows = entries('S01E01.mp4', 'S01E03.mp4', 'S02E01.mp4');
    assert.equal(nextTorrentEntry(rows, rows[0]), null);
    rows = entries('S01E01.mp4', 'S01E02-a.mp4', 'S01E02-b.mp4');
    assert.equal(nextTorrentEntry(rows, rows[0]), null);
});

test('season folder supplies context for numbered episode files', () => {
    const rows = entries('Season 2/03 - Return.mkv', 'Сезон 2/Серия 04.mp4', 'Season 2/05-06.mkv', 'Extras/01.mp4');
    const byName = name => rows.find(row => row.name === name);
    assert.equal(byName('03 - Return.mkv').season, 2);
    assert.equal(byName('03 - Return.mkv').episode, 3);
    assert.equal(byName('Серия 04.mp4').episode, 4);
    assert.equal(byName('05-06.mkv').episode, null);
    assert.equal(byName('01.mp4').episode, null);
});
