const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const store = new Map();
const app = vm.createContext({
    URL,
    activeProfile:()=>'main', storeKey:key=>key,
    localStorage: {getItem: k => store.get(k), setItem: (k,v) => store.set(k,v)},
    saveLocal: (k,v) => store.set(k,v),
    readJson: (v,fallback) => JSON.parse(v || fallback)
});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../app/src/main/assets/playback.js'),'utf8'), app);
const item = {url:'https://rukino.ru/series/14610135'};
const ctx = (season,episode) => ({item,id:'14610135',seasonKey:String(season),episodeKey:String(episode)});
test('episode override, season default and first viewing of another season', () => {
    const a={method:'collaps',label:'Collaps',base:'14610135'}, b={method:'vibix',label:'Vibix',base:'https://kinonox.com/watch/tv/291507'};
    assert.equal(app.sourcePreferences(ctx(1,2)).choice,undefined);
    app.rememberPlayer(ctx(1,2),a,true);
    assert.equal(app.sourcePreferences(ctx(1,3)).choice.label,'Collaps');
    app.rememberPlayer(ctx(1,3),b,true);
    assert.equal(app.sourcePreferences(ctx(1,2)).choice.label,'Collaps');
    assert.equal(app.sourcePreferences(ctx(1,4)).choice.label,'Vibix');
    assert.equal(app.sourcePreferences(ctx(2,1)).choice,undefined);
    assert.equal(app.sourcePreferences(ctx(2,1)).suggestion.label,'Vibix');
    assert.equal(app.editionNote({url:'https://rutube.ru/play/embed/example'}),'Возможны сокращения');
    assert.equal(app.editionNote({url:'https://example.org/?site=rutube.ru'}),'');
});
test('a missing saved source opens the picker and never starts a different episode',async()=>{
    const dialog={}, cancel={isConnected:true};let reason;
    Object.assign(app,{seriesContext:()=>ctx(1,2),beginDialog:()=>{},btn:()=>cancel,modal:{append(){}},focus:()=>{},
        otherSites:(external,msg)=>{reason=msg;},request:async()=>({}),Cinema:{play:()=>assert.fail('unexpected playback')}});
    app.rememberPlayer(ctx(1,2),{method:'collaps',label:'Collaps',base:'14610135'},true);
    await app.playSeries(false,true);
    assert.match(reason,/Collaps/);
});
test('«Смотреть» never reuses the remembered source silently',async()=>{
    let opened=null;
    Object.assign(app,{otherSites:(external,msg)=>{opened={external,msg};},request:async()=>assert.fail('no lookup without asking')});
    await app.playSeries(false);
    assert.deepEqual(opened,{external:false,msg:undefined});
});
test('«Скачать через плеер» is read before the dialog closes and never reaches an external player',()=>{
    const launches=[];let pending=false;
    Object.assign(app,{consumeSave:()=>{const v=pending;pending=false;return v;},closeDialog:()=>{pending=false;},
        Cinema:{play:(_item,data)=>launches.push(JSON.parse(data).saveOffline)}});
    const episode={...ctx(1,2),detail:{page:item.url}}, route={method:'collaps',label:'Collaps',base:'14610135'}, option={p:{url:'https://example.org/a.mp4'},page:item.url};
    pending=true;app.launchSeries(episode,route,option,false,true);
    app.launchSeries(episode,route,option,false,true);
    pending=true;app.launchSeries(episode,route,option,true,true);
    assert.deepEqual(launches,[true,false,false]);
    assert.equal(pending,false);
});

test('the card lookup says which way has the title, and only when it is sure', () => {
    const src = fs.readFileSync(path.join(__dirname,'../app/src/main/assets/series-source.js'),'utf8');
    const ctx = vm.createContext({detail:null,kinopoiskId:()=>'',plural:(n,a,b,c)=>n%10===1&&n%100!==11?a:n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?b:c});
    vm.runInContext(src.slice(src.indexOf('// \'sites\' or \'torrent\'')), ctx);
    const series={kind:'Сериал'};
    const state=(sites,torrents)=>({stopped:false,sites:{done:true,count:0,failed:0,...sites},torrents:{done:true,count:0,failed:false,...torrents}});
    assert.equal(ctx.onlyWay(state({count:2},{}),series),'sites');
    assert.equal(ctx.onlyWay(state({},{count:5}),series),'torrent');
    assert.equal(ctx.onlyWay(state({count:1},{count:5}),series),'');
    assert.equal(ctx.onlyWay(state({},{}),series),'');
    // A site that did not answer may have it: do not skip the choice.
    assert.equal(ctx.onlyWay(state({failed:1},{count:5}),series),'');
    assert.equal(ctx.onlyWay(state({count:2},{failed:true}),series),'');
    assert.equal(ctx.onlyWay({...state({count:2},{}),torrents:{done:false,count:0}},series),'');
    assert.equal(ctx.availabilityText(state({count:3},{}),'sites','x',series),'Есть на 3 сайтах');
    assert.equal(ctx.availabilityText(state({count:1},{}),'sites','x',series),'Есть на 1 сайте');
    assert.equal(ctx.availabilityText(state({},{count:12}),'torrent','x',series),'Найдено 12 раздач');
    assert.equal(ctx.availabilityText(state({},{}),'torrent','x',series),'Раздач не нашлось');
    assert.equal(ctx.availabilityText(state({},{}),'sites','x',series),'На сайтах не нашлось');
    assert.equal(ctx.availabilityText(state({failed:2},{}),'sites','x',series),'x');
    // A film with a Kinopoisk id still has the Collaps player even when no site search found it.
    ctx.kinopoiskId=()=>'123';
    assert.equal(ctx.onlyWay(state({},{count:5}),{kind:'Фильм'}),'');
});

test('the card lookup runs once, two sites at a time, and stops when the card is left', async () => {
    const src = fs.readFileSync(path.join(__dirname,'../app/src/main/assets/series-source.js'),'utf8');
    const timers=[], asked=[];let running=0,peak=0;
    const answers={};
    const ctx = vm.createContext({URL,detail:null,currentItem:null,timers,
        setTimeout:fn=>timers.push(fn),
        searchText:t=>String(t).toLowerCase(), tmdbTitle:()=>null, seriesSource:()=>null, torrentOnly:()=>false,
        searchSites:()=>['https://own.example','https://a.example','https://b.example','https://c.example','https://d.example','https://e.example'],
        searchTorrents:async()=>({items:[{},{}]}),
        titlesAt:(site,term)=>{asked.push(site);running++;peak=Math.max(peak,running);
            return new Promise(ok=>{answers[site]=()=>{running--;ok({items:site==='https://b.example'?[{url:site+'/x',title:term,kind:'Сериал'}]:[]});};});}});
    vm.runInContext(src.slice(src.indexOf('const availabilities')), ctx);
    const item={url:'https://own.example/s/1',title:'Северный свет',kind:'Сериал',year:2026};
    ctx.currentItem=item;
    ctx.prefetchSources(item);ctx.prefetchSources(item);
    assert.equal(timers.length,1,'one lookup per title');
    timers.shift()();
    const tick=()=>new Promise(r=>setImmediate(r));
    await tick();
    assert.deepEqual(asked,['https://a.example','https://b.example'],'own site is not searched, two at a time');
    answers['https://a.example']();answers['https://b.example']();await tick();await tick();
    assert.equal(peak,2);
    // The viewer leaves: running sites finish, the rest are not asked, the partial answer is forgotten.
    ctx.currentItem=null;
    answers['https://c.example']();answers['https://d.example']();await tick();await tick();
    assert.ok(!asked.includes('https://e.example'));
    assert.equal(ctx.availabilityFor(item),null);
    // A full run on another visit: own site + b.example, both torrents.
    ctx.currentItem=item;ctx.prefetchSources(item);timers.shift()();
    for(let i=0;i<6;i++){await tick();for(const k of Object.keys(answers)){const f=answers[k];delete answers[k];f();}}
    const state=ctx.availabilityFor(item);
    assert.equal(state.sites.done,true);assert.equal(state.sites.count,2);assert.equal(state.torrents.count,2);
});

test('torrent episode rows and the primary button use the selected season and release', async()=>{
    const script=fs.readFileSync(path.join(__dirname,'../app/src/main/assets/series-source.js'),'utf8');
    const release={magnet:'magnet:test'};
    const entries=[1,2].map(season=>({season,episode:1,name:'episode.mkv',file:{id:season+10}}));
    const torrent={hash:'chosen',files:entries};
    const launches=[];
    let pickSeason,pickEpisode,primary;
    const element=()=>({isConnected:true,append(){},remove(){},replaceChildren(){},setAttribute(){},querySelector(){}});
    const ctx=vm.createContext({
        el:element,detail:{},slowTorrentPhrase:'',setTimeout,clearTimeout,viewings:[],focus(){},
        torrentListing:async r=>{assert.equal(r,release);return torrent;},
        torrentEpisodeEntries:files=>files,episodeGuide:()=>new Promise(()=>{}),
        setPrimary:(_,label,fn)=>{primary=fn;},partNumber:p=>Number(p.label.split(' ')[1]),
        nextEpisode:parts=>({part:parts[0],verb:'Смотреть'}),
        partList:(parts,_,season,select)=>{
            if(season)pickSeason=i=>select(parts[i]);else pickEpisode=i=>select(parts[i]);
        },
        rememberTorrent(){},torrentPickerReturn:null,launchTorrentEntry:(_,t,all,entry)=>launches.push([t.hash,entry.file.id])
    });
    vm.runInContext(script.slice(script.indexOf('const torrentSeasonChoice'),script.indexOf('// Where the open title')),ctx);
    ctx.appendTorrentParts({url:'series'}, {release}, element(),element());
    await new Promise(resolve=>setImmediate(resolve));
    pickSeason(1);pickEpisode(0);primary();
    assert.deepEqual(launches,[['chosen',12],['chosen',12]]);
});
