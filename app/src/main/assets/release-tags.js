'use strict';

function parseReleaseTitle(title) {
    const value = String(title || '').replace(/[–—]/g, '-');
    const pick = rules => rules.filter(([, pattern]) => pattern.test(value)).map(([label]) => label);
    const quality = pick([['4K', /\b(?:4k|uhd|2160[pр])/i], ...[1080,720,480].map(n =>
        [n+'p', new RegExp('\\b'+n+'[pрi](?![a-zа-я0-9])','i')])])[0] || '';
    const dynamic = pick([['HDR', /\bHDR(?:10\+?)?(?![a-z])/i], ['Dolby Vision', /\b(?:dolby[ .-]*vision|dovi|dv)\b/i]]);
    const codecs = pick([['HEVC', /\b(?:hevc|[hx][. ]?265)\b/i], ['AV1', /\bAV1\b/i], ['H.264', /\b(?:avc|[hx][. ]?264)\b/i]]);
    const rip = pick([['WEB-DLRip', /web[ .-]?dlrip/i], ['WEB-DL', /web[ .-]?dl(?!rip)/i], ['WEBRip', /web[ .-]?rip/i],
        ['BDRip', /\bbdrip/i], ['BluRay', /\bblu[ .-]?ray/i], ['HDTVRip', /\bhdtvrip/i], ['HDTV', /\bhdtv(?!rip)/i], ['HDRip', /\bhdrip/i]])[0] || '';
    const voice = pick([['Дубляж', /дубл(?:яж|ир)|(?:^|[|,[ ])D(?=$|[\s,|\]])/i],
        ['Многоголосая', /многоголос|(?:^|[|,[ ])(?:MVO|P)(?=$|[\s,|\]])/i],
        ['Двухголосая', /двух?голос|(?:^|[|,[ ])(?:DVO|P2)(?=$|[\s,|\]])/i],
        ['Авторская', /авторск|(?:^|[|,[]) *[AА](?=$|[\s,|\]])/i]]);
    const studios = pick([['LostFilm', /lost[ .-]*film/i], ['HDRezka', /hd[ .-]*rezka/i], ['NewStudio', /new[ .-]*studio/i],
        ['Кубик в Кубе', /кубик[ .-]*в[ .-]*кубе|kubik[ .-]*v[ .-]*kube/i], ['AlexFilm', /alex[ .-]*film/i],
        ['Jaskier', /jaskier/i], ['Пифагор', /пифагор|pifagor/i], ['TVShows', /tvshows/i], ['Red Head Sound', /red head sound/i],
        ['ViruseProject', /viruseproject/i], ['LE-Production', /le-production/i], ['WinMedia', /winmedia/i]]);
    const subtitles = /субтитр|(?:^|[^а-яa-z])(?:суб|subs?|subtitles)(?:$|[^а-яa-z])/i.test(value) && !/без суб|no subs/i.test(value);
    const seasons = [];
    for (const match of value.matchAll(/(?:\bS|сезон[ыа]?\s*|\b(?=\d{1,2}x\d))(\d{1,2})(?!\d)(?:\s*-\s*S?(\d{1,2})(?!\d))?(?:[ .,:_-]*(?:E|x|сери[ияй]+)\s*(\d{1,3})(?:\s*-\s*E?(\d{1,3}))?(?:\s*из\s*(\d{1,3}))?)?/gi)) {
        const [,season,lastSeason,first,last,total] = match;
        seasons.push({season:+season,lastSeason:lastSeason?+lastSeason:null,first:first?+first:null,last:first?+(last||first):null,total:total?+total:null});
    }
    const range = value.match(/(?:^|[\s[(])(\d{1,3})\s*-\s*(\d{1,3})\s*из\s*(\d{1,3})/i);
    if(range && !seasons.some(s=>s.first!==null)){
        const part = seasons[seasons.length-1] || {season:null,lastSeason:null};
        Object.assign(part,{first:+range[1],last:+range[2],total:+range[3]});
        if(!seasons.length)seasons.push(part);
    }
    for(const s of seasons)s.complete=s.total!==null ? s.first===1 && s.last===s.total :
        /полный сезон|сезон полностью|complete season|season complete/i.test(value) ? true : null;
    const episodeTags = seasons.map(s=>{
        const season=s.season===null?'':'S'+String(s.season).padStart(2,'0');
        const end=s.lastSeason===null?'':'–S'+String(s.lastSeason).padStart(2,'0');
        const episodes=s.first===null?'':String(s.first)+(s.last!==s.first?'–'+s.last:'')+(s.total?' из '+s.total:'');
        return [season+end,episodes,s.complete?'Полный сезон':''].filter(Boolean).join(' ');
    });
    const tags=[quality,...dynamic,...codecs,rip,...studios,...voice,subtitles?'Субтитры':'',...episodeTags].filter(Boolean);
    return {quality,dynamic,codecs,rip,voice,studios,subtitles,seasons,tags};
}
// Why a release will not play on this device, or '' when it will or the device did not say.
function unsupportedFormat(title,tags,support){
    if(!support || support.hevc===undefined)return '';
    const value=String(title || '');
    if(tags.quality==='4K' && support.uhd===false)return '4K';
    if(tags.codecs.includes('AV1') && !support.av1)return 'AV1';
    if(tags.codecs.includes('HEVC')){
        if(!support.hevc)return 'HEVC';
        if(!support.hevc10 && (/\b10[ -]?bit\b|\bhi10p?\b/i.test(value) || tags.dynamic.length))return 'HEVC 10 бит';
    }
    return '';
}
function recommendedRelease(rows){
    const rank={'4K':4,'1080p':3,'720p':2,'480p':1};
    let best=null;
    for(const row of rows){
        if(row.unsupported || Number(row.release.seeds)<5 || !Number.isFinite(Number(row.release.seeds)))continue;
        const quality=rank[row.tags.quality] || 0;
        if(!best || quality>(rank[best.tags.quality] || 0) ||
            (quality===(rank[best.tags.quality] || 0) && +row.release.seeds>+best.release.seeds))best=row;
    }
    return best?.release || null;
}
if(typeof module!=='undefined')module.exports={parseReleaseTitle,recommendedRelease,unsupportedFormat};
