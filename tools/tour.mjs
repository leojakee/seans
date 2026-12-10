// node tools/tour.mjs [mobile|tv]. Debug APK and a running emulator are required.
import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {adb, appId, sleep, webView} from './device.mjs';

const mode = process.argv[2] || 'mobile';
if (!['mobile','tv'].includes(mode)) throw new Error('Use mobile or tv.');
const output = resolve(process.env.SEANS_SHOTS || 'shots');
mkdirSync(output, {recursive: true});
adb('shell', 'am', 'start', '-W', '-n', appId + '/app.seans.cinema.MainActivity');
const cdp = await webView();
const run = expression => cdp.evaluate(expression);
const code = fn => '(' + fn.toString() + ')()';

async function shot(name, condition) {
  if (condition) await cdp.until(condition);
  await run(`new Promise(done=>{
    const timeout=setTimeout(done,1500);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{clearTimeout(timeout);done();}));
  })`);
  await sleep(500);
  const unnamed = await run(code(() => [...document.querySelectorAll('button')].filter(button =>
    button.getClientRects().length && !button.closest('[inert],#sidemenu:not(.open)') &&
    !button.getAttribute('aria-label')?.trim() && !button.textContent.trim()).map(button => button.className)));
  assert.deepEqual(unnamed, [], 'Icon buttons must be named in ' + name);
  if (process.env.SEANS_TALKBACK && ['home','series','series-source','downloads','settings'].includes(name)) {
    assert.match(adb('shell','dumpsys','accessibility').toString(),/Bound services:.*TalkBack/i);
    const tree = await cdp.send('Accessibility.getFullAXTree');
    const expected = {home:'Смотреть',series:'Северный свет','series-source':'Откуда смотреть',downloads:'Загрузки',settings:'Настройки'};
    assert.ok(tree.nodes.some(node=>!node.ignored && node.name?.value===expected[name]), 'Accessible name on '+name);
    adb('shell','uiautomator','dump','/sdcard/seans-accessibility.xml');
    const hierarchy=adb('exec-out','cat','/sdcard/seans-accessibility.xml');
    assert.ok(hierarchy.includes(`package="${appId}"`) && hierarchy.includes(expected[name]),
      'Android accessibility tree must contain the app screen '+name);
    writeFileSync(resolve(output,name+'-accessibility.xml'),hierarchy);
  }
  const png = adb('exec-out', 'screencap', '-p');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  writeFileSync(resolve(output, mode + '-' + name + '.png'), png);
  console.log(mode, name);
}
function key(code) { adb('shell', 'input', 'keyevent', code); }

try {
  await cdp.until("typeof openSection==='function'");
  await run(`typeof initialProfile==='undefined'?Promise.resolve():new Promise(done=>{
    const timeout=setTimeout(done,2000);
    initialProfile.finally(()=>{clearTimeout(timeout);done();});
  })`);
  await run(code(() => {
    const year = new Date().getFullYear();
    const item = {url:'https://fixture.invalid/series',title:'Северный свет',kind:'Сериал',year,score:'8.2',
      poster:'https://image.tmdb.org/t/p/w500/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg'};
    const season = n => ({url:item.url+'/season/'+n,label:'Сезон '+n});
    const episode = (s,n,name) => ({url:season(s).url+'/episode/'+n,label:'Серия '+n,season:s,name});
    const series = [season(1),season(2)], chapters = [episode(2,1,'Встреча'),episode(2,2,'Письмо'),episode(2,3,'Дорога домой')];
    const movie = {url:'https://fixture.invalid/movie',title:'Последний поезд',kind:'Фильм',year,
      poster:'https://image.tmdb.org/t/p/w500/q6y0Go1tsGEsmtFryDOJo3dEmqu.jpg'};
    const suggestion = {...movie,url:'https://www.themoviedb.org/movie/1234'};
    const titles = [item,movie,...['Остров','Маяк','Тихий город','Дальний берег','Два утра','Янтарь'].map((title,i)=>({
      ...([item,movie][i%2]),url:'https://fixture.invalid/title/'+i,title
    }))];
    const detailBase = {item,title:item.title,description:'Три истории из маленького города на севере.',
      genres:'Драма',players:[{type:'direct',label:'MP4',url:'https://fixture.invalid/first.mp4'}],
      seasons:series,episodes:chapters,activeSeason:series[1].url,similar:[movie,titles[2]],
      cast:[{name:'Елена Мирова',role:'Анна'},{name:'Илья Волков',role:'Алексей'}]};
    const magnet = 'magnet:?xt=urn:btih:1234567890abcdef1234567890abcdef12345678';
    const release = {title:'Северный свет S02E01-08 из 10 WEB-DL 1080p HDR LostFilm',magnet,size:'2 ГБ',seeds:9,tracker:'Тест'};
    window.tourFixture = {item, series, chapters, detailBase, release,batches:[]};
    const originalRequest = request;
    window.tourRealRequest = originalRequest;
    request = async (method,args) => {
      if (method === 'list') return {root:args.mirror || mirror,items:titles,categories:{}};
      if (method === 'detail') {
        if(args.url===movie.url)return {...detailBase,item:movie,title:movie.title,page:movie.url,seasons:[],episodes:[],activeSeason:'',similar:[]};
        return {...detailBase,page:args.url,players:[{...detailBase.players[0],url:args.url+'.mp4'}],
          activeEpisode:chapters.some(part=>part.url===args.url)?args.url:''};
      }
      if (method === 'downloadSize') return {bytes:104857600};
      if (method === 'tmdbSearch') return {items:args.query==='Пос'?[suggestion]:[]};
      if (method === 'tmdbTitle') return {item:suggestion,description:detailBase.description};
      if (method === 'offlineDownload') {
        if(args.action==='startBatch'){tourFixture.batches.push(args.items);return {added:args.items.length,existing:0};}
        return {jobs:[],free:0};
      }
      if (method === 'update') return {newer:false,betaChannel:args.beta};
      if (method === 'torrents') return {items:[release,{...release,title:'Северный свет S02 WEB-DL 720p Дубляж',seeds:4,magnet:magnet.replace(/[0-9a-f]{8}(?=&|$)/i,'00000000')}]};
      if (method === 'schedule') {
        const day = n => new Date(Date.now()+n*86400000).toISOString().slice(0,10);
        return {status:'Running',episodes:Array.from({length:10},(_,i)=>({season:2,episode:i+1,name:'',airdate:day(i<8?-70+i*7:7*(i-7))}))};
      }
      if (method === 'torrentFiles') {
        await new Promise(resolve=>setTimeout(resolve,200));
        return {hash:'1234567890abcdef1234567890abcdef12345678',files:['S01E01','S02E01','S02E02','S02E03'].map((path,id)=>({id,path:path+'.mkv',bytes:80000000}))};
      }
      if (method === 'profileBackup') return {history:[],seriesTracks:{},seasonQuality:{},mirror};
      if (method === 'releaseHistory') return {items:[],next:false};
      return originalRequest(method,args);
    };
    if(dialog==='first')dialog='mode';
    if(dialog)closeDialog();
    viewings=[{item,page:chapters[0].url,title:'Северный свет, сезон 2, серия 1',position:8500,duration:30000,finished:true},
      {item,page:chapters[1].url,title:'Северный свет, сезон 2, серия 2',position:10000,duration:35000,finished:false}];
    home={root:mirror,items:titles,categories:{}};
    feeds.clear();
  }));
  await run("applyMode("+JSON.stringify(mode)+");navigate('home')");
  await shot('home', "document.querySelectorAll('.card').length>3");
  if(await run("typeof renderSection==='function'")){
    for(const [section,fn] of [['library','showLibrary'],['downloads','showDownloads'],['search','showSearch']]){
      await run(`window.tourRender=window[${JSON.stringify(fn)}];window[${JSON.stringify(fn)}]=()=>{throw new Error('tour')};navigate(${JSON.stringify(section)})`);
      await cdp.until("root.querySelector('[role=alert] button')===document.activeElement");
      await run(`window[${JSON.stringify(fn)}]=window.tourRender;document.activeElement.click()`);
      await cdp.until("!root.querySelector('[role=alert]')");
    }
    await run("navigate('home')");
  }
  await run("editSearchSite()");
  await shot('add-site',"dialog==='edit-search-site' && modal.querySelector('input')");
  await run("closeDialog()");
  await run(code(() => {
    ++version;
    const base = tourFixture.item;
    const films = Array.from({length:24}, (_,i)=>({...base,url:base.url+'/poster-check/'+i,title:'Постер '+(i+1)}));
    root.replaceChildren(shelf('Проверка постеров',grid(films,true)));
    window.scrollTo(0,0);
  }));
  await cdp.until("root.querySelectorAll('.card').length===24 && !!root.querySelector('.card:first-child img[src]')");
  assert.equal(await run("!!root.querySelector('.card:last-child img[src]')"),false);
  await run("root.querySelector('.card:last-child').scrollIntoView({block:'nearest',inline:'nearest'})");
  await cdp.until("!!root.querySelector('.card:last-child img[src]')");

  await run(code(()=>{
    openSection('search');
    searchFilters={...filterDefaults,kind:'Фильм',from:'2026',to:'2026',rating:'9',genre:'драма',site:mirror};
    filtersOpen=true;
    const base=home.items[1];
    window.tourSearchHome=home;
    home={root:mirror,categories:{},next:mirror+'/page/2',items:[
      {...base,title:'Фильм 2026',score:'9.1',year:'2026',kind:'Фильм',genres:'Драма'},
      {...base,url:base.url+'/other',title:'Другой жанр',score:'9.5',year:'2026',kind:'Фильм',genres:'Комедия'}
    ]};
    showSearch();startSearch('');
  }));
  await cdp.until("document.querySelectorAll('#search-results .card').length===1 && document.querySelector('[data-focus-id=more]')");
  await sleep(350);
  assert.equal(await run("results.sites[0].visited.size"),1);
  assert.equal(await run("searchGroups(results)[0].items[0].title"),'Фильм 2026');
  await shot('search-filters');
  await run("home=window.tourSearchHome;searchFilters={...filterDefaults};filtersOpen=false;results=null;showSearch()");
  await run("openSection('search');startSearch('Северный свет')");
  await shot('search', "document.querySelector('#search-results .card')");
  await run("openItem(tourFixture.item,tourFixture.chapters[1].url,document.querySelector('#search-results .card'))");
  await shot('series', "document.querySelector('.episode-list [aria-current=true]')");
  await run("document.querySelector('.episode-list').scrollIntoView({block:'center'})");
  await shot('episodes');
  if (mode === 'tv') {
    await run("const testParts=tourFixture.chapters.map(({name,...part})=>part);root.querySelector('.episode-list').replaceWith(partList(testParts,testParts[1].url,false,()=>{}));focus(root.querySelector('.episode-list [aria-current=true]'))");
    await cdp.until("document.activeElement.matches('.episode-list.compact [aria-current=true]')");
    key('KEYCODE_DPAD_RIGHT');
    await cdp.until("document.activeElement.matches('.episode-list.compact .option:last-child')");
    await shot('episode-grid');
    await run("focus(root.querySelector('.cast-list li'))");
    await cdp.until("document.activeElement.matches('.cast-list li:first-child')");
    key('KEYCODE_DPAD_RIGHT');
    await cdp.until("document.activeElement.matches('.cast-list li:nth-child(2)')");
    await shot('cast');
    await run("focus(root.querySelector('.similar .card'))");
    await cdp.until("document.activeElement.matches('.similar .card:first-child')");
    key('KEYCODE_DPAD_RIGHT');
    await cdp.until("document.activeElement.matches('.similar .card:nth-child(2)')");
    key('KEYCODE_DPAD_LEFT');
    await cdp.until("document.activeElement.matches('.similar .card:first-child')");
    key('KEYCODE_DPAD_CENTER');
    await cdp.until("root.querySelector('h1')?.textContent==='Последний поезд'");
    key('KEYCODE_BACK');
    await cdp.until("document.activeElement.matches('.similar .card:first-child')");
    await shot('similar');
  }
  // A series has one «Смотреть»; its source (a site or a torrent release) is chosen once and changed from the source line.
  // Without a chosen source the card shows no seasons or episodes, only «Смотреть».
  await run("openItem(tourFixture.item,tourFixture.item.url,null)");
  await cdp.until("root.querySelector('.series-source-hint') && !root.querySelector('.episode-list,.part-seasons')");
  await run("window.scrollTo(0,0);root.querySelector('.actions .primary').focus();root.querySelector('.actions .primary').click()");
  await shot('series-source', "dialog==='series-source' && modal.querySelectorAll('.way').length===2");
  const tree = await cdp.send('Accessibility.getFullAXTree');
  const named = tree.nodes.filter(node=>!node.ignored).map(node=>[node.role?.value,node.name?.value]);
  assert.ok(named.some(([role,name])=>role==='dialog' && name==='Откуда смотреть'));
  assert.ok(named.some(([role,name])=>role==='button' && name==='Закрыть'));
  assert.ok(named.some(([role,name])=>role==='button' && name?.startsWith('С сайта')));
  assert.equal(await run("modal.contains(document.activeElement)"),true);
  assert.ok(!named.some(([role,name])=>role==='button' && name==='Продолжить с 0:10'),
    'Background controls must be hidden from accessibility while a dialog is open.');

  if (mode === 'tv') {
    await cdp.until("modal.contains(document.activeElement) && document.activeElement.textContent.includes('С сайта')");
    key('KEYCODE_DPAD_DOWN');
    await cdp.until("document.activeElement.textContent.includes('Через торрент')");
    key('KEYCODE_DPAD_CENTER');
  } else {
    await run("[...modal.querySelectorAll('.way')].find(row=>row.textContent.includes('Через торрент')).click()");
  }
  // Releases show how many of the announced episodes they hold, complete ones first, with language and subtitle filters.
  await shot('releases', "dialog==='torrent-list' && modal.querySelector('.source-options .option .coverage')?.textContent==='Сезон 2 · 8 из 10 серий · все вышедшие'");
  if (mode === 'tv') {
    await cdp.until("document.activeElement.textContent.includes('1080p')");
    key('KEYCODE_DPAD_CENTER');
  } else {
    await run("modal.querySelector('.source-options .option').click()");
  }
  // The series page now lists the episodes inside the chosen release.
  await cdp.until("!dialog && root.querySelector('.torrent-parts .episode-list') && root.querySelector('[data-source-line]')?.textContent.includes('Торрент')");
  await run("root.querySelector('.torrent-parts').scrollIntoView({block:'center'})");
  await shot('torrent-episodes', "root.querySelectorAll('.torrent-parts .part-seasons .option').length===2 && root.querySelector('.actions .primary')?.textContent.includes('серия 1')");
  if (mode === 'tv') await cdp.until("document.activeElement.matches('.actions .primary')");
  await run("window.scrollTo(0,0)");
  await run("downloadSeason(tourFixture.item,tourFixture.chapters)");
  await cdp.until("modal.querySelector('.source-options .option')?.textContent==='MP4'");
  await run("modal.querySelector('.source-options .option').click()");
  await shot('season-confirm', "modal.textContent.includes('3 серии') && modal.textContent.includes('300 МБ') && modal.querySelector('[role=switch]').checked");
  assert.equal(await run('tourFixture.batches.length'),0);
  await run("modal.querySelector('[role=switch]').click();modal.querySelector('.primary').click()");
  await cdp.until("tourFixture.batches.length===1 && tourFixture.batches[0].length===3 && tourFixture.batches[0].every(job=>job.allowMetered)");
  await run("closeDialog()");
  await run("openSection('downloads')");
  await shot('downloads', "!!document.querySelector('.download-list')");
  await run("downloadLinkDialog(()=>{})");
  await shot('download-link', "dialog==='download-link'");
  await run("closeDialog();openSection('library');profileSheet()");
  await shot('profile', "dialog==='profile'");
  await run("profilesDialog()");
  await shot('profiles', "dialog==='profiles'");
  await run("closeDialog();openSection('settings')");
  await shot('settings', "root.querySelectorAll('.settings-row').length>6");
  await run("torrentEngineDialog()");
  await shot('torrent-engine', "dialog==='torrent-engine' && modal.querySelector('[aria-pressed=true]')?.textContent.includes('Сеанс Торрент')");
  // The built-in engine must load its native library and start on the device: an unknown release then ends
  // with «no peers», not with an engine or TorrServe error.
  const engine = await run(`tourRealRequest('torrentFiles',{magnet:'magnet:?xt=urn:btih:'+'0123456789abcdef'.repeat(3).slice(0,40),waitMs:5000})
    .then(()=>'files',e=>e.code+': '+e.message)`);
  console.log('built-in torrent engine:', engine);
  assert.match(engine, /^torrentNoPeers/, 'The built-in torrent engine must start on the device.');
  await run("closeDialog()");
  await run("tilesDialog()");
  await shot('tiles', "dialog==='tiles'");
  await run("closeDialog();downloadCleanupSettings()");
  await shot('cleanup', "modal.querySelectorAll('.segment-options .option').length===6");
  assert.ok(await run("innerWidth<360 || new Set([...modal.querySelectorAll('.cleanup-periods>.option')].map(row=>row.offsetTop)).size===1"),
    'Cleanup periods must fit in one row at ordinary screen widths.');
  await run("closeDialog();Cinema.logUiError('list','SocketTimeoutException');errorReport()");
  await shot('report', "dialog==='error-report' && modal.querySelector('.report-errors li')?.textContent.includes('Каталог не ответил (таймаут)')");
  assert.equal(await run("modal.textContent.includes('SocketTimeoutException')"),false);

  if (mode === 'tv') {
    await run("closeDialog();searchDraft='';openSection('search')");
    await cdp.until("document.activeElement.id==='title-query' && root.querySelector('.suggestion-row')");
    key('KEYCODE_DPAD_DOWN');
    await cdp.until("document.activeElement.matches('.suggestion-row .option')");
    key('KEYCODE_DPAD_RIGHT');
    await cdp.until("document.activeElement.matches('.suggestion-row .icon-button')");
    key('KEYCODE_DPAD_LEFT');
    await cdp.until("document.activeElement.matches('.suggestion-row .option')");
    await shot('suggestions');
    key('KEYCODE_DPAD_UP');
    await cdp.until("document.activeElement.id==='title-query'");
    await run("catalogEnabled=true;const input=$('title-query');input.value='Пос';input.dispatchEvent(new Event('input'))");
    await cdp.until(`root.querySelector('.search-suggestions button[data-suggestion*="themoviedb"]')`);
    key('KEYCODE_DPAD_DOWN');
    await cdp.until("document.activeElement.dataset.suggestion?.includes('themoviedb')");
    key('KEYCODE_DPAD_CENTER');
    await cdp.until("root.querySelector('h1')?.textContent==='Последний поезд'");
    key('KEYCODE_BACK');
    await cdp.until("document.activeElement.dataset.suggestion?.includes('themoviedb')");
    await run("catalogEnabled=false");
    const dialogs = [
      ['modePicker(false)','mode'],['playbackDefaultDialog("video")','playback-default'],
      ['manageSearchSites()','manage-sites'],['catalogSettings()','catalog-settings'],['metadataSettings()','metadata-settings'],
      ['downloadCleanupSettings()','download-cleanup'],['updateDialog()','update'],['releaseHistoryDialog()','update'],
      ['profileSheet()','profile'],['renameProfile()','profile'],['clearHistoryDialog()','profile'],
      ['importDialog()','import'],['importProfile()','profile-import'],['exportProfile()','profile-backup'],
    ];
    for (const [action, name] of dialogs) {
      await run("closeDialog();"+action);
      await cdp.until("dialog==="+JSON.stringify(name)+" && modal.contains(document.activeElement)");
      key('KEYCODE_DPAD_DOWN');
      await cdp.until("modal.contains(document.activeElement) && document.activeElement.getClientRects().length");
    }
    await run("closeDialog();openItem(tourFixture.item,tourFixture.item.url,null)");
    await cdp.until("root.querySelector('[data-source-line]')");
    await run("const line=root.querySelector('[data-source-line]');line.focus();line.click()");
    await cdp.until("dialog==='series-source' && modal.contains(document.activeElement)");
    key('KEYCODE_BACK');
    await cdp.until("!dialog && document.activeElement.matches('[data-source-line]')");
    console.log('TV dialog focus and return verified');
  }
} finally {
  cdp.close();
}
