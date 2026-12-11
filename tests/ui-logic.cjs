const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

function load(file, name, next, context = {}) {
    const source = readFileSync(join(__dirname, '../app/src/main/assets', file), 'utf8');
    let start = source.indexOf('function ' + name + '(');
    if (source.slice(start - 6, start) === 'async ') start -= 6;
    const boundary = source.indexOf('function ' + next + '(', start + 1);
    const end = boundary < 0 ? -1 : source.lastIndexOf('\n', boundary);
    assert.ok(start >= 0 && end > start, name);
    return vm.runInNewContext(source.slice(start, end) + '\n' + name, context);
}

function element(tag, className, text = '') {
    return { tag, className, text, children: [], append(...children) { this.children.push(...children); } };
}

test('watchWay offers sites and torrents for a film, a series picks its source', () => {
    const film = {title:'Последний поезд',kind:'Фильм',year:2026};
    const modal = element('section');
    modal.querySelector = () => modal.children[1];
    let title, focused, torrent, online = 0, sourcePicker = 0;
    const context = {
        currentItem:film, detail:{year:2026}, modal, seriesContext:()=>null, torrentOnly:()=>false, seasons:[], episodes:[],
        sectionPage:'', activeEpisode:'', partNumber:()=>0, savedTorrent:()=>null,
        beginDialog:(kind, value)=>{assert.equal(kind,'watch-way');title=value;},
        el:element, btn:(_,action,className)=>({...element('button',className),action}),
        icon:name=>element('span',name), focus:button=>{focused=button;},
        torrentChoice:()=>({}), torrentDialog:(source,year)=>{torrent={source,year};},
        seriesSourceDialog:()=>{sourcePicker++;}, effectiveSeriesSource:()=>null,
        availabilityFor:()=>null, watchAvailability:()=>()=>{}, onlyWay:()=>'', tmdbTitle:()=>null, prefersExternal:()=>false,
    };
    const watch = load('cinema.js', 'watchWay', 'continueWay', context);
    watch(()=>online++);
    assert.equal(title,'Как смотреть');
    const rows=modal.children.slice(1);
    assert.deepEqual(rows.map(row=>row.children[1].text),['Онлайн','Через торрент']);
    assert.equal(focused,rows[0]);
    rows.forEach(row=>row.action());
    assert.equal(online,1);
    assert.deepEqual(torrent,{source:film,year:2026});
    context.currentItem = {title:'Северный свет',kind:'Сериал',year:2026};
    watch(()=>online++);
    assert.equal(sourcePicker,1);
    // On an open website episode «другой источник» lists that episode's players.
    context.seriesContext = ()=>({season:2,episode:3,activeEpisode:'e3'});
    context.effectiveSeriesSource = ()=>({type:'site',url:'https://rukino.ru/series/1'});
    watch(()=>online++);
    assert.equal(online,2);
    assert.equal(sourcePicker,1);
});

test('«Смотреть» on a film opens the only way the card lookup found', () => {
    const film = {title:'Последний поезд',kind:'Фильм',year:2026,url:'https://www.themoviedb.org/movie/1'};
    let only='', opened='', note='', dialog=null;
    const context = {
        currentItem:film, detail:{year:2026}, modal:element('section'), seriesContext:()=>null, torrentOnly:()=>false, seasons:[], episodes:[],
        sectionPage:'', activeEpisode:'', partNumber:()=>0, savedTorrent:()=>null, beginDialog:kind=>{dialog=kind;},
        el:element, btn:(_,action,className)=>({...element('button',className),action}), icon:name=>element('span',name), focus:()=>{},
        torrentChoice:()=>({}), torrentDialog:(item,year,hint,external,options)=>{opened='torrent';note=options?.note || '';},
        availabilityFor:()=>({}), watchAvailability:()=>()=>{}, onlyWay:()=>only, tmdbTitle:()=>null, prefersExternal:()=>false,
    };
    const watch = load('cinema.js', 'watchWay', 'continueWay', context);
    only='torrent';watch(()=>{opened='online';},false,false,true);
    assert.equal(opened,'torrent');assert.match(note,/На сайтах/);assert.equal(dialog,null);
    only='sites';watch(()=>{opened='online';},false,false,true);
    assert.equal(opened,'online');assert.equal(dialog,null);
    // «Назад» from the releases comes back to the choice: no skipping without «Смотреть».
    only='torrent';opened='';watch(()=>{opened='online';});
    assert.equal(dialog,'watch-way');assert.equal(opened,'');
});

test('continue resumes the way the series was last watched', () => {
    let stored = null, played = '';
    const context = {
        sourcePreferences:()=>({choice:{label:'Collaps'}}), savedTorrent:()=>({title:'S02'}),
        torrentOnly:()=>false, lastWay:()=>stored, torrentChoice:()=>({label:'LostFilm · 1080p'}), prefersExternal:()=>false,
        torrentEpisode:(item,year,hint)=>{played='torrent '+hint.episode;}, playSeries:(external,auto)=>{played='online '+auto;},
    };
    const way = load('cinema.js', 'continueWay', 'promotePlayAction', context);
    const ctx = {item:{url:'u',year:2026},season:2,episode:4,detail:{}};
    assert.equal(way(ctx).label,'Collaps');
    stored = {way:'torrent'};
    const torrent = way(ctx);
    assert.equal(torrent.label,'LostFilm · 1080p');
    torrent.play();
    assert.equal(played,'torrent 4');
    context.sourcePreferences = ()=>({});context.savedTorrent = ()=>null;
    assert.equal(way(ctx),null);
});

test('torrent-only skips the choice and resumes only torrents', () => {
    const film = {title:'Последний поезд',kind:'Фильм',year:2026};
    let torrent = null, opened = false;
    const watch = load('cinema.js', 'watchWay', 'continueWay', {
        currentItem:film, detail:{}, modal:element('section'), seriesContext:()=>null, torrentOnly:()=>true,
        seasons:[], episodes:[], sectionPage:'', activeEpisode:'', partNumber:()=>0,
        beginDialog:()=>{opened=true;}, torrentDialog:(source,year,hint)=>{torrent={source,hint};},
    });
    watch();
    assert.equal(opened,false);
    assert.equal(torrent.source,film);
    const context = {
        torrentOnly:()=>true, sourcePreferences:()=>({choice:{label:'Collaps'}}), savedTorrent:()=>null,
        lastWay:()=>null, torrentChoice:()=>({label:'LostFilm'}), prefersExternal:()=>false,
    };
    const way = load('cinema.js', 'continueWay', 'promotePlayAction', context);
    const ctx = {item:{url:'u',year:2026},season:2,episode:4,detail:{}};
    assert.equal(way(ctx),null);
    context.savedTorrent = ()=>({title:'S02'});
    assert.equal(way(ctx).label,'LostFilm');
});

test('torrent resume stays first when the offline check completes later', () => {
    const add = load('cinema.js', 'promotePlayAction', 'showDetail');
    const buttons = [];
    function button(label, ...classes) {
        const set = new Set(classes);
        return {label,dataset:{},classList:{add:value=>set.add(value),remove:value=>set.delete(value),contains:value=>set.has(value)},
            after(other){buttons.splice(buttons.indexOf(this)+1,0,other);}};
    }
    const actions = {querySelector:()=>buttons.find(row=>row.classList.contains('primary')), prepend:row=>buttons.unshift(row)};
    buttons.push(button('Смотреть','primary'));
    const resume = add(actions,button('Продолжить · Серия 3'),2);
    const remaining = add(actions,button('Смотреть скачанное'),1);
    assert.equal(remaining,resume);
    assert.deepEqual(buttons.map(row=>row.label),['Продолжить · Серия 3','Смотреть скачанное','Смотреть']);
    assert.deepEqual(buttons.filter(row=>row.classList.contains('primary')),[resume]);
});

test('releaseQuality reads resolution and HDR from a release title', () => {
    const quality = load('sources.js','releaseQuality','torrentEpisodeEntries');
    assert.equal(quality('Show 2160p Dolby Vision'),'4K HDR');
    assert.equal(quality('Show UHD HDR10+'),'4K HDR');
    assert.equal(quality('Show 1080i'),'1080i');
    assert.equal(quality('Show 720p SDR'),'720p');
    assert.equal(quality('Show WEB-DL'),'');
});

test('storageText wraps only the sizes in strong elements', () => {
    const render=load('cinema.js','storageText','plural',{el:element,document:{createTextNode:text=>text}});
    const row=render(['Скачано ','32 МБ'],null,[' · свободно ','4,7 ГБ']);
    assert.deepEqual(row.children.map(child=>typeof child==='string'?child:[child.tag,child.text]),
        ['Скачано ',['strong','32 МБ'],' · свободно ',['strong','4,7 ГБ']]);
});

test('plural uses the Russian forms for teens and compound numbers', () => {
    const plural=load('cinema.js','plural','showDownloads');
    assert.deepEqual([0,1,2,4,5,11,14,20,21,22,25,111].map(n=>plural(n,'one','few','many')),
        ['many','one','few','few','many','many','many','many','one','few','many','many']);
});

test('error preview uses local time and keeps technical categories out of the message', () => {
    const summary=load('sources.js','errorSummary','downloadCleanupLabel');
    const at=new Date(2026,10,30,18,11).toISOString();
    const now=new Date(2026,10,30,20);
    assert.equal(summary({at,operation:'list',type:'SocketTimeoutException'},now),'сегодня 18:11 · Каталог не ответил (таймаут)');
    assert.equal(summary({at:'invalid',operation:'constructor',type:'IllegalStateException'},now),'Ошибка приложения');
    assert.match(summary({at,operation:'detail',type:'UnknownHostException'},new Date(2026,11,1)),/18:11 · Не загрузилась карточка \(нет связи с сервером\)$/);
});

test('home shelf builds beyond the viewport in later frames and stops on navigation', async () => {
    const frames = [], batches = [];
    const host = {isConnected:true};
    const create = load('cinema.js','shelfGrid','getDetail',{
        posterGrid:items=>{batches.push(items);return host;},
        updatePosterGrid:(target,items)=>{assert.equal(target,host);batches.push(items);},
        afterFrame:()=>new Promise(resolve=>frames.push(resolve))
    });
    assert.equal(create(Array.from({length:20},(_,i)=>i)),host);
    assert.deepEqual(batches.map(items=>items.length),[8]);
    frames.shift()();
    await new Promise(setImmediate);
    assert.deepEqual(batches.map(items=>items.length),[8,16]);
    host.isConnected=false;
    frames.shift()();
    await host.ready;
    assert.deepEqual(batches.map(items=>items.length),[8,16]);
});

test('a launch target stays pending until the first-run mode has been selected', () => {
    let reads = 0;
    const opened = [];
    const globals = {
        dialog:'first',
        Cinema:{takeLaunch:()=>{reads++;return '{"section":"downloads"}';}},
        readJson:JSON.parse,closeMenu:()=>{},closeDialog:()=>{},
        openSection:section=>opened.push(section),
    };
    const launch = load('cinema.js','openLaunch','showContinue',globals);
    launch();
    assert.equal(reads,0);
    globals.dialog='';
    launch();
    assert.equal(reads,1);
    assert.deepEqual(opened,['downloads']);
});

test('catalogue views share requests in flight and allow a retry after failure', async () => {
    const waits = [];
    const loadPage = load('sources.js','catalogPage','firstAvailableCatalog',{
        catalogPages:new Map(), markSite:()=>{},
        request:(method,args)=>new Promise((resolve,reject)=>waits.push({method,args,resolve,reject}))
    });
    const site = 'https://fixture.invalid';
    const first = loadPage(site);
    assert.equal(loadPage(site,''),first);
    const category = loadPage(site,'/movies');
    assert.notEqual(first,category);
    assert.equal(waits.length,2);
    const timeout = new Error('timeout');
    waits[0].reject(timeout);
    await assert.rejects(first,timeout);
    const retry = loadPage(site);
    assert.notEqual(retry,first);
    waits[1].resolve('movies');
    waits[2].resolve('home');
    assert.deepEqual(await Promise.all([category,retry]),['movies','home']);
});

test('catalogue fallback keeps three requests in flight and stops after a winner', async () => {
    const waits = [];
    const pick = load('sources.js','firstAvailableCatalog','catalogWithFallback',{
        version:7,
        catalogPage:site=>new Promise((resolve,reject)=>waits.push({site,resolve,reject}))
    });
    const first = pick(['a','b','c','d','e'],7,new Error('offline'));
    assert.deepEqual(waits.map(row=>row.site),['a','b','c']);
    waits[0].reject(new Error('timeout'));
    await new Promise(setImmediate);
    assert.deepEqual(waits.map(row=>row.site),['a','b','c','d']);
    waits[3].resolve('result');
    assert.equal(await first,'result');
    waits[1].reject(new Error('timeout'));
    waits[2].resolve('older result');
    await new Promise(setImmediate);
    assert.equal(waits.length,4);
});

test('a mirror that keeps failing rests longer, and a success clears it', () => {
    const storage = new Map();
    const context = {
        localStorage:{getItem:key=>storage.get(key) ?? null,setItem:(key,value)=>storage.set(key,value)},
        saveLocal:(key,value)=>storage.set(key,value),
        readJson:(raw,fallback)=>JSON.parse(raw || fallback)
    };
    const markSite = load('sources.js','markSite','siteResting',context);
    context.siteHealth = load('sources.js','siteHealth','markSite',context);
    const resting = load('sources.js','siteResting','healthyFirst',context);
    context.siteResting = resting;
    const healthyFirst = load('sources.js','healthyFirst','catalogPage',context);
    const now = Date.now();
    markSite('a',false);
    assert.equal(resting('a',now+9*60000),true);
    assert.equal(resting('a',now+11*60000),false);
    markSite('a',false);
    assert.equal(resting('a',now+19*60000),true);
    assert.deepEqual(healthyFirst(['a','b']),['b','a']);
    markSite('a',true);
    assert.equal(resting('a'),false);
    for(let i=0;i<9;i++)markSite('a',false);
    assert.equal(resting('a',now+2*3600000+1000),false);
});

test('a slow mirror is not waited for: backups start and the first answer becomes the mirror', async () => {
    const waits = [], switched = [];
    const context = {
        version:3, mirror:'slow', root:{replaceChildren:()=>{}}, note:()=>null, siteName:site=>site,
        knownSites:()=>['slow','dead','good'], catalogPatience:6000, healthyFirst:sites=>sites, siteResting:()=>false,
        switchSite:data=>switched.push(data.root), setTimeout:(fn)=>setTimeout(fn,0),
        catalogPage:site=>new Promise((resolve,reject)=>waits.push({site,resolve,reject}))
    };
    context.firstAvailableCatalog = load('sources.js','firstAvailableCatalog','catalogSlow',context);
    context.catalogSlow = load('sources.js','catalogSlow','catalogWithFallback',context);
    const fallback = load('sources.js','catalogWithFallback','settings',context);
    const result = fallback(3);
    await new Promise(resolve=>setTimeout(resolve,5));
    assert.deepEqual(waits.map(row=>row.site),['slow','dead','good']);
    waits[1].reject(new Error('timeout'));
    waits[2].resolve({root:'good'});
    assert.deepEqual(await result,{root:'good'});
    assert.deepEqual(switched,['good']);
});

test('when every mirror fails the original error is reported', async () => {
    const waits = [];
    const context = {
        version:1, mirror:'a', root:{replaceChildren:()=>{}}, note:()=>null, siteName:site=>site,
        knownSites:()=>['a','b'], catalogPatience:6000, healthyFirst:sites=>sites, siteResting:()=>false, switchSite:()=>{},
        setTimeout:()=>{}, catalogPage:site=>new Promise((resolve,reject)=>waits.push({site,resolve,reject}))
    };
    context.firstAvailableCatalog = load('sources.js','firstAvailableCatalog','catalogSlow',context);
    context.catalogSlow = load('sources.js','catalogSlow','catalogWithFallback',context);
    const fallback = load('sources.js','catalogWithFallback','settings',context);
    const original = new Error('a is down');
    const result = fallback(1);
    waits[0].reject(original);
    await new Promise(setImmediate);
    waits[1].reject(new Error('b is down'));
    await assert.rejects(result,original);
});

test('JacRed accepts only HTTPS service origins',()=>{
    const origin=load('sources.js','jacRedOrigin','jacRedDialog',{URL});
    assert.equal(origin('https://mirror.example:8443/'),'https://mirror.example:8443');
    for(const url of ['http://mirror.example','https://user@mirror.example','https://mirror.example/x'])assert.throws(()=>origin(url));
});

test('the schedule shows the season of the next episode and marks what is out', () => {
    const summary = load('cinema.js', 'scheduleSummary', 'appendSchedule');
    const data = {status:'Running', episodes:[
        {season:1,episode:1,airdate:'2025-01-01'},{season:2,episode:1,airdate:'2026-11-27'},
        {season:2,episode:2,airdate:'2026-12-04'},{season:2,episode:3,airdate:'2026-12-11'},{season:2,episode:4,airdate:'bad'}]};
    const result = summary(data,'2026-12-05');
    assert.equal(result.season,2);
    assert.equal(result.next.episode,3);
    assert.deepEqual(result.episodes.map(row=>[row.episode,row.aired]),[[1,true],[2,true],[3,false]]);
    const ended = summary({status:'Ended',episodes:data.episodes.slice(0,2)},'2026-12-05');
    assert.equal(ended.next,null);assert.equal(ended.ended,true);assert.equal(ended.season,2);
    assert.equal(summary({episodes:[]},'2026-12-05'),null);
});
