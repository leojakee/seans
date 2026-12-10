'use strict';

const foreignTracker = tracker => /torrentgalaxy/i.test(tracker || '');
// tracker: where the release came from. Russian trackers carry a Russian track unless the title says otherwise.
function parseReleaseTitle(title, tracker = '') {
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
    const subtitles = /субтитр|(?:^|[^а-яa-z])(?:суб|subs?|subtitles|[em]subs?)(?:$|[^а-яa-z])/i.test(value) && !/без суб|no subs/i.test(value);
    // Subtitle notes ("Sub (Rus, Eng)", "ESubs") name languages that are not audio tracks.
    const subtitleText = value.match(/(?:субтитры|subs?|subtitles|суб)\s*[:(]?[^\])|]{0,40}/gi) || [];
    const subtitleLanguages = subtitles ? [['RU', /\b(?:rus|russian)\b|рус/i], ['EN', /\b(?:eng|english)\b|англ/i]]
        .filter(([, pattern]) => subtitleText.some(part => pattern.test(part)) ||
            (pattern.source.includes('eng') ? /\b(?:esubs?|eng[ .]?subs?)\b/i : /\brus[ .]?subs?\b/i).test(value))
        .map(([label]) => label) : [];
    const audioText = subtitleText.reduce((text, part) => text.replace(part, ' '), value);
    const noRussian = /без перевода|no rus/i.test(value);
    const ru = !noRussian && (voice.length > 0 || studios.length > 0 || /\b(?:rus|russian)\b|русск|рус\.|\bдубл/i.test(audioText) ||
        (!!tracker && !foreignTracker(tracker)));
    const en = /\b(?:original|eng(?:lish)?)\b|оригинал|англ/i.test(audioText) || (foreignTracker(tracker) && !ru);
    const audio = [ru ? 'RU' : '', en ? 'EN' : ''].filter(Boolean);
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
    // Russian sound is the norm here, so it is named only beside an original track or on a foreign tracker.
    const audioTag = en ? 'Звук ' + audio.join(' + ') : ru && foreignTracker(tracker) ? 'Звук RU' : '';
    const subtitleTag = subtitles ? 'Субтитры' + (subtitleLanguages.length ? ' ' + subtitleLanguages.join(', ') : '') : '';
    const tags=[quality,...dynamic,...codecs,rip,...studios,...voice,audioTag,subtitleTag,...episodeTags].filter(Boolean);
    return {quality,dynamic,codecs,rip,voice,studios,subtitles,subtitleLanguages,audio,seasons,tags};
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
// The voice-overs a release offers, as choices for the first torrent question.
function releaseVoices(tags){
    const voices=tags.studios.map(name=>({key:'studio:'+name,label:name}));
    if(!voices.length)voices.push(...tags.voice.map(name=>({key:'voice:'+name,label:name})));
    if(!voices.length && tags.audio.includes('RU'))voices.push({key:'ru',label:'Русская, студия не указана'});
    if(tags.audio.includes('EN'))voices.push({key:'en',label:'Оригинал (английский)'});
    return voices;
}
function voiceOptions(rows){
    const options=new Map();
    for(const row of rows)for(const voice of releaseVoices(row.tags)){
        const option=options.get(voice.key) || {...voice,rows:[],seeds:0,subtitles:false,qualities:new Set()};
        option.rows.push(row);option.seeds+=Number(row.release.seeds) || 0;
        option.subtitles=option.subtitles || row.tags.subtitles;
        option.qualities.add(row.tags.quality || '');
        options.set(voice.key,option);
    }
    const order=key=>key==='ru'?1:key==='en'?2:0;
    return [...options.values()].sort((a,b)=>order(a.key)-order(b.key) || b.seeds-a.seeds);
}
// How much of the wanted season a release holds: episodes (1000 for a whole season), seasons, and whether
// the wanted episode is inside (true, false, or null when the title does not say).
function releaseCoverage(release,tags,season,episode){
    season=Number(season) || 0;episode=Number(episode) || 0;
    if(Array.isArray(release.episodes)){
        const own=release.episodes.filter(row=>!season || Number(row.season)===season);
        return {episodes:own.length,seasons:new Set(release.episodes.map(row=>row.season)).size,
            has:episode?own.some(row=>Number(row.episode)===episode):own.length>0};
    }
    if(!tags.seasons.length)return {episodes:0,seasons:0,has:null};
    let episodes=0,seasons=0,has=false,known=false;
    for(const part of tags.seasons){
        const from=part.season,to=part.lastSeason ?? part.season;
        seasons+=from===null?1:Math.max(1,to-from+1);
        if(season && from!==null && (season<from || season>to))continue;
        const whole=part.first===null || part.complete===true || (from!==null && to>from);
        const count=whole?1000:part.last-part.first+1;
        if(count>episodes)episodes=count;
        if(whole || !episode){has=true;continue;}
        if(episode>=part.first && episode<=part.last)has=true;
        known=true;
    }
    return {episodes,seasons,has:has?true:known || season?false:null};
}
// Releases to try, best first: alive, holding the episode, as many episodes and seasons as possible, most seeds.
function rankReleases(rows,season,episode){
    const alive=row=>Number(row.release.seeds)>=3;
    return rows.map(row=>({row,cover:releaseCoverage(row.release,row.tags,season,episode)}))
        .filter(({cover})=>cover.has!==false)
        .sort((a,b)=>Number(!!b.row.unsupported===false)-Number(!!a.row.unsupported===false) ||
            Number(alive(b.row))-Number(alive(a.row)) || Number(b.cover.has===true)-Number(a.cover.has===true) ||
            b.cover.episodes-a.cover.episodes || b.cover.seasons-a.cover.seasons ||
            (Number(b.row.release.seeds) || 0)-(Number(a.row.release.seeds) || 0))
        .map(({row})=>row);
}

// Episodes per season from the episode guide (TVmaze or TMDB): {season:{total,aired}}, numbers only.
function guideSeasons(rows,today){
    const seasons={};
    for(const row of rows || []){
        const season=Number(row.season), episode=Number(row.episode);
        if(!(season>0) || !(episode>0))continue;
        const s=seasons[season] || (seasons[season]={total:0,aired:0});
        s.total++;
        if(!today || !row.airdate || row.airdate<=today)s.aired++;
    }
    return seasons;
}
// What a release holds against the guide: [{season,have,total,aired,whole}] for every season it names.
// have is null when the title promises a whole season and the guide does not know its length.
function releaseSeasons(release,tags,guide={}){
    const out=new Map();
    const put=(season,have,whole,announced)=>{
        const g=guide[season], total=g?.total || announced || null;
        // A whole season holds what has aired so far.
        const known=whole?(g?.aired || total):have;
        const prev=out.get(season);
        if(prev && (prev.have===null || known!==null && prev.have>=known))return;
        out.set(season,{season,have:known,total,aired:g?.aired || total,whole:whole || (known!==null && total!==null && known>=total)});
    };
    if(Array.isArray(release.episodes)){
        const counts=new Map();
        for(const row of release.episodes){const s=Number(row.season) || 1;counts.set(s,(counts.get(s) || 0)+1);}
        for(const [season,count] of counts)put(season,count,false,null);
    }else for(const part of tags.seasons){
        if(part.season===null){
            // "1-8 из 10" without a season: a one-season show.
            const keys=Object.keys(guide).map(Number);
            const only=keys.length===1?keys[0]:keys.find(k=>part.total && guide[k].total===part.total) || 1;
            if(part.first!==null)put(only,part.last-part.first+1,part.complete===true,part.total);
            continue;
        }
        const to=part.lastSeason ?? part.season;
        for(let season=part.season;season<=to && season-part.season<40;season++){
            const whole=part.first===null || part.complete===true || to>part.season;
            put(season,whole?null:part.last-part.first+1,whole,part.total);
        }
    }
    return [...out.values()].sort((a,b)=>a.season-b.season);
}
// One line for a release: which seasons and how many of the announced episodes, and whether nothing aired is missing.
function coverageSummary(parts){
    if(!parts.length)return {text:'',complete:null,episodes:0,seasons:0};
    const range=parts.length===1?'Сезон '+parts[0].season:
        parts.every((p,i)=>!i || p.season===parts[i-1].season+1)?'Сезоны '+parts[0].season+'–'+parts[parts.length-1].season:
        'Сезоны '+parts.map(p=>p.season).join(', ');
    const known=parts.every(p=>p.have!==null && p.total!==null);
    const have=parts.reduce((n,p)=>n+(p.have || 0),0), total=parts.reduce((n,p)=>n+(p.total || 0),0);
    const complete=parts.every(p=>p.whole || (p.have!==null && p.aired!==null && p.have>=p.aired));
    let count='';
    if(known)count=have+' из '+total+' '+(total%10===1 && total%100!==11?'серии':'серий')+(complete && have<total?' · все вышедшие':'');
    else if(parts.every(p=>p.have!==null))count=have+' '+(have%10===1 && have%100!==11?'серия':have%10>=2 && have%10<=4 && (have%100<10 || have%100>=20)?'серии':'серий');
    else if(complete)count=parts.length>1?'целиком':'весь сезон';
    return {text:[range,count].filter(Boolean).join(' · '),complete,episodes:known || parts.every(p=>p.have!==null)?have:1000*parts.length,seasons:parts.length};
}
// Series releases for the source list: playable and alive first, then the most complete, then the most seeds.
function orderSeriesReleases(rows){
    const alive=row=>Number(row.release.seeds)>=3;
    return rows.slice().sort((a,b)=>Number(!a.unsupported)<Number(!b.unsupported)?1:Number(!a.unsupported)>Number(!b.unsupported)?-1:
        Number(alive(b))-Number(alive(a)) || Number(b.coverage?.complete===true)-Number(a.coverage?.complete===true) ||
        (b.coverage?.episodes || 0)-(a.coverage?.episodes || 0) || (b.coverage?.seasons || 0)-(a.coverage?.seasons || 0) ||
        (Number(b.release.seeds) || 0)-(Number(a.release.seeds) || 0));
}
// Language and subtitle filters for releases: '' passes everything.
function matchesLanguage(tags,language){return !language || tags.audio.includes(language);}
function matchesSubtitles(tags,subtitles){
    if(!subtitles)return true;
    if(subtitles==='any')return tags.subtitles;
    return tags.subtitleLanguages.includes(subtitles);
}
if(typeof module!=='undefined')module.exports={parseReleaseTitle,recommendedRelease,unsupportedFormat,releaseVoices,voiceOptions,releaseCoverage,rankReleases,
    guideSeasons,releaseSeasons,coverageSummary,orderSeriesReleases,matchesLanguage,matchesSubtitles};
