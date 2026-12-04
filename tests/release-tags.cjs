const assert=require('node:assert/strict');
const {test}=require('node:test');
const {parseReleaseTitle}=require('../app/src/main/assets/release-tags.js');
// Titles transcribed from Rutor's December 1 listings and related releases for From (torrent 863958).
for(const {title,expected} of require('./release-titles.json')){
    test(title,()=>assert.deepEqual(parseReleaseTitle(title).tags,expected));
}
test('an episode range alone leaves completeness unknown',()=>{
    assert.deepEqual(parseReleaseTitle('S01E01-08').seasons,[{season:1,lastSeason:null,first:1,last:8,total:null,complete:null}]);
    assert.equal(parseReleaseTitle('1-8 из 10').seasons[0].complete,false);
    assert.deepEqual(parseReleaseTitle('Сезон 1, серии 1-12 из 12').tags,['S01 1–12 из 12 Полный сезон']);
});
test('mixed technical and translation labels',()=>{
    assert.deepEqual(parseReleaseTitle('480p BluRay AV1 двухголосая NewStudio Кубик в Кубе Jaskier Пифагор субтитры').tags,
        ['480p','AV1','BluRay','NewStudio','Кубик в Кубе','Jaskier','Пифагор','Двухголосая','Субтитры']);
});


test('recommendation uses the visible selection, quality and seed threshold',()=>{
    const pick=require('../app/src/main/assets/release-tags').recommendedRelease;
    const rows=[['4K',4],['720p',15],['1080p',5],['1080p',7]].map(([quality,seeds])=>({tags:{quality},release:{seeds}}));
    assert.equal(pick(rows),rows[3].release);
    assert.equal(pick(rows.slice(0,3)),rows[2].release);
    assert.equal(pick(rows.slice(0,1)),null);
});

test('releases in formats the device cannot decode are marked and never recommended', () => {
    const { parseReleaseTitle, recommendedRelease, unsupportedFormat } = require('../app/src/main/assets/release-tags.js');
    const old = {hevc: true, hevc10: false, av1: false, vp9: true, uhd: false};
    const mark = title => unsupportedFormat(title, parseReleaseTitle(title), old);
    assert.equal(mark('Show S01E01 1080p AV1 10bit-MeGusta'), 'AV1');
    assert.equal(mark('Show 2026 S01 2160p NF WEB-DL DDP5.1 DV HDR H.265-FLUX'), '4K');
    assert.equal(mark('Show 1080p 10bit WEBRip x265'), 'HEVC 10 бит');
    assert.equal(mark('Show 1080p WEBRip x265'), '');
    assert.equal(mark('Show 1080p WEB H264-CAKES'), '');
    assert.equal(unsupportedFormat('Show 1080p AV1', parseReleaseTitle('Show 1080p AV1'), {}), '');
    const row = (title, seeds) => {
        const tags = parseReleaseTitle(title);
        return {release: {title, seeds}, tags, unsupported: unsupportedFormat(title, tags, old)};
    };
    const rows = [row('Show 1080p AV1', 90), row('Show 720p x264', 20)];
    assert.equal(recommendedRelease(rows).title, 'Show 720p x264');
});

test('audio and subtitle languages become tags', () => {
    const { parseReleaseTitle } = require('../app/src/main/assets/release-tags.js');
    const rutracker = parseReleaseTitle('Шоу / Show [S01] (2025) WEB-DL 1080p | MVO (LostFilm) + Original + Sub (Rus, Eng)', 'rutracker');
    assert.deepEqual(rutracker.audio, ['RU', 'EN']);
    assert.deepEqual(rutracker.subtitleLanguages, ['RU', 'EN']);
    assert.ok(rutracker.tags.includes('Звук RU + EN') && rutracker.tags.includes('Субтитры RU, EN'));
    const subsOnly = parseReleaseTitle('Шоу [S01] 1080p | Дубляж | Sub (Eng)', 'rutor');
    assert.deepEqual(subsOnly.audio, ['RU']);
    assert.ok(!subsOnly.tags.some(tag => tag.startsWith('Звук')));
    const galaxy = parseReleaseTitle('Show S01E02 1080p WEB H264-ESubs', 'TorrentGalaxy');
    assert.deepEqual(galaxy.audio, ['EN']);
    assert.ok(galaxy.tags.includes('Звук EN') && galaxy.tags.includes('Субтитры EN'));
    assert.deepEqual(parseReleaseTitle('Show S01 1080p RUS ENG', 'TorrentGalaxy').audio, ['RU', 'EN']);
});

test('voice-overs group releases, a studio wins over the bare voice type', () => {
    const { parseReleaseTitle, voiceOptions } = require('../app/src/main/assets/release-tags.js');
    const row = (title, seeds, tracker = 'rutor') => ({release: {title, seeds, tracker}, tags: parseReleaseTitle(title, tracker)});
    const options = voiceOptions([row('Шоу [S01] 1080p | MVO | LostFilm', 40), row('Шоу [S01] 720p | LostFilm', 10),
        row('Шоу [S01] 1080p | Дубляж', 5), row('Шоу [S01] 1080p', 2), row('Show S01 1080p WEB', 90, 'TorrentGalaxy')]);
    assert.deepEqual(options.map(option => option.label),
        ['LostFilm', 'Дубляж', 'Русская, студия не указана', 'Оригинал (английский)']);
    assert.equal(options[0].rows.length, 2);
    assert.deepEqual([...options[0].qualities].sort(), ['1080p', '720p']);
});

test('the release with the episode and the most episodes is tried first', () => {
    const { parseReleaseTitle, rankReleases, releaseCoverage } = require('../app/src/main/assets/release-tags.js');
    const row = (title, seeds, extra = {}) => ({release: {title, seeds, ...extra}, tags: parseReleaseTitle(title)});
    const partial = row('Шоу [S02] 1-4 из 10 1080p', 200);
    const missing = row('Шоу [S02] 1-3 из 10 1080p', 300);
    const whole = row('Шоу [S02] 1080p', 30);
    const pack = row('Шоу [S01-S03] 1080p', 25);
    const dead = row('Шоу [S01-S04] 1080p', 1);
    const unknown = row('Шоу 1080p', 500);
    assert.deepEqual(rankReleases([partial, missing, whole, pack, dead, unknown], 2, 4).map(r => r.release.title),
        ['Шоу [S01-S03] 1080p', 'Шоу [S02] 1080p', 'Шоу [S02] 1-4 из 10 1080p', 'Шоу 1080p', 'Шоу [S01-S04] 1080p']);
    const grouped = {title: 'Show S02', seeds: 10, episodes: [{season: 2, episode: 1}, {season: 2, episode: 2}]};
    assert.deepEqual(releaseCoverage(grouped, parseReleaseTitle(grouped.title), 2, 3), {episodes: 2, seasons: 1, has: false});
    assert.equal(releaseCoverage(grouped, parseReleaseTitle(grouped.title), 2, 2).has, true);
});
