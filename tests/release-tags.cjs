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
