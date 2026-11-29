'use strict';
// Older Android TV WebViews support append() before replaceChildren().
if (!Element.prototype.replaceChildren) {
    Element.prototype.replaceChildren=function(...children) {
        this.textContent='';
        this.append(...children);
    };
}
const $ = id => document.getElementById(id);
const root = $('content'), veil = $('veil'), modal = $('modal');
const pending = new Map(), detailCache = new Map();
const movieMetadata = new Map();
let serial=0, version=0, tab='home', category='Все', mirror=Cinema.mirror();
let mode=localStorage.getItem('mode') || '', dialog='', priorFocus=null;
let home=null, results=null, query='', detail=null, selected=0, seasons=[], episodes=[];
let currentItem=null, returnScroll=0, titleButton=null, sectionPage='', activeEpisode='';
let settingsReturn=null, refreshSearchOnReturn=false;
// Profiles: favourites, searches and history belong to the active profile; the first profile keeps the old keys.
function activeProfile(){return localStorage.getItem('activeProfile') || 'main';}
function storeKey(name){const id=activeProfile();return id==='main'?name:name+'@'+id;}
function profiles(){const list=readJson(localStorage.getItem('profiles'),'[]');return list.length?list:[{id:'main',name:localStorage.getItem('profileName') || 'Зритель'}];}
Cinema.setProfile(activeProfile());
let favorites=readJson(localStorage.getItem(storeKey('favorites')),'[]'), viewings=readJson(Cinema.history(),'[]');
function saveFavorites(){localStorage.setItem(storeKey('favorites'),JSON.stringify(favorites));Cinema.syncFavorites(JSON.stringify(favorites));}
Cinema.syncFavorites(JSON.stringify(favorites));
function readJson(raw,fallback) { try {return JSON.parse(raw || fallback);} catch (_) {return JSON.parse(fallback);} }
function request(method,args) {
    const id=++serial;
    return new Promise((ok,no)=>{pending.set(id,{ok,no});Cinema.request(id,method,JSON.stringify(args));});
}
function reply(id,error,data) {
    const cb=pending.get(id); if(!cb)return;
    pending.delete(id); if(error)cb.no(new Error(error)); else cb.ok(JSON.parse(data));
}
function el(tag,cls,text) {
    const n=document.createElement(tag); if(cls)n.className=cls; if(text)n.textContent=text; return n;
}
function btn(label,fn,cls='secondary') {const b=el('button',cls,label); b.type='button';b.onclick=fn;return b;}
function img(url,lazy=false) {
    const im=el('img'); im.alt=''; if(lazy)im.loading='lazy';
    if(url && url.startsWith('https://')) im.src=url; else im.hidden=true;
    im.onerror=()=>im.hidden=true; return im;
}
const meta=item=>[item.kind,item.year].filter(Boolean).join('  ·  ');
function reveal(n) {
    const r=n.getBoundingClientRect(), top=mode==='tv'?24:72;
    if(r.top<top || r.bottom>window.innerHeight-16)n.scrollIntoView({block:'center',inline:'nearest'});
    else n.scrollIntoView({block:'nearest',inline:'nearest'});
}
function focus(n) {if(n)requestAnimationFrame(()=>{if(n.isConnected){n.focus({preventScroll:true});reveal(n);}});}
function note(title,message,action,label='Повторить') {
    const n=el('section','message'); n.append(el('h2','',title));
    if(message)n.append(el('p','',message)); if(action)n.append(btn(label,action));return n;
}
function failure(error,retry) {
    root.append(note('Не удалось загрузить',error.message,retry),btn('Настройки зеркала',settings,'subtle'));
}
const categorySections={'Все':'home','Каталог':'catalog','Фильмы':'movies','Сериалы':'series'};
function currentSection(){return tab==='home'?categorySections[category]:tab;}
function drawChrome(){SeansUI.selectTab(tab,currentSection(),mode==='tv');}
function setTab(value) {
    root.classList.remove('detail-page');
    tab=value;detail=null;currentItem=null;++version;
    drawChrome();
    window.scrollTo(0,0);
}
// The phone opens its menu from Home. On TV the left arrow opens the drawer.
let menuOpen=false, menuReturn=null;
function openMenu(){
    if(menuOpen || dialog)return;
    menuOpen=true;menuReturn=mode==='mobile'?document.querySelector('[data-tab=home]'):document.activeElement;
    SeansUI.menu(true);root.inert=true;document.body.classList.add('menu-open');
    focus(document.querySelector('#sidemenu .on') || document.querySelector('#sidemenu button'));
}
function closeMenu(restore=true){
    if(!menuOpen)return;
    menuOpen=false;SeansUI.menu(false);root.inert=false;document.body.classList.remove('menu-open');
    if(restore)focus(menuReturn && menuReturn.isConnected && !menuReturn.closest('#sidemenu')?menuReturn:entry());
    menuReturn=null;
}
function toggleMenu(){if(menuOpen)closeMenu();else openMenu();}
function homeNavigation(){
    if(menuOpen || (tab==='home' && category==='Все' && !currentItem)){toggleMenu();return;}
    openSection('home');
}
function entry(){
    // Where focus lands after switching sections: the first card, else the first control of the page.
    return root.querySelector('.card') || root.querySelector('button:not(.back),input') || document.querySelector('[data-tab].on');
}
function openSection(id){
    closeMenu(false);
    if(id==='settings'){settings();return;}
    if(id==='search' || id==='library' || id==='continue' || id==='downloads'){navigate(id);}
    else{
        const next=Object.keys(categorySections).find(c=>categorySections[c]===id) || 'Все';
        if(tab!=='home' || currentItem){category='Все';navigate('home');}
        if(next!=='Все')selectCategory(next);else if(category!=='Все'){category='Все';showHome();drawChrome();}
    }
    if(mode==='tv')setTimeout(()=>focus(entry()),60);
}
function navigate(name) {
    if(name==='settings' && tab!=='settings')settingsReturn={tab,category};
    setTab(name);
    if(name==='home')showHome();
    else if(name==='search'){
        showSearch();
        if(refreshSearchOnReturn){refreshSearchOnReturn=false;startSearch(query);}
    }
    else if(name==='continue')showContinue();
    else if(name==='downloads')showDownloads();
    else if(name==='settings')showSettings();
    else showLibrary();
}
function grid(items) {
    return SeansUI.grid(items.map(item=>({item,meta:meta(item),open:button=>openItem(item,item.url,button)})));
}
async function getDetail(url) {
    if(detailCache.has(url)){const hit=detailCache.get(url);detailCache.delete(url);detailCache.set(url,hit);return hit;}
    const data=await request('detail',{url});
    if(detailCache.size>=40)detailCache.delete(detailCache.keys().next().value);
    detailCache.set(url,data);return data;
}
async function showHome() {
    const token=++version;
    root.replaceChildren();
    if(category!=='Все'){
        if(mode!=='tv')root.append(homeCategories());
        showFeed(category,token);
        return;
    }
    if(!home){
        // Start from the catalogue saved last time, then refresh it quietly; skeleton cards while nothing is known.
        const cached=readJson(localStorage.getItem('homeCache'),'null');
        if(cached && cached.root===mirror && Array.isArray(cached.items) && cached.items.length){home=cached;refreshHome();}
        else{
            root.append(skeleton());
            try {const data=await catalogWithFallback(token);if(token!==version)return;home=data;cacheHome(data);}
            catch(e){
                if(token===version){
                    root.replaceChildren();
                    if(Cinema.tmdbEnabled())showShelves(token);else failure(e,showHome);
                }
                return;
            }
        }
    }
    if(token!==version)return;
    root.replaceChildren();
    showShelves(token);
}
function settleFocus(){
    // On a TV something must always be focused, or the remote seems dead.
    const a=document.activeElement;
    if(mode==='tv' && !dialog && !menuOpen && (!a || a===document.body || !a.isConnected))focus(entry());
}
function homeCategories(){
    const row=el('div','chips home-categories');
    row.setAttribute('aria-label','Разделы каталога');
    for(const name of Object.keys(categorySections)){
        const chip=btn(name,()=>selectCategory(name),'chip');
        chip.setAttribute('aria-pressed',String(category===name));
        row.append(chip);
    }
    return row;
}
function showShelves(token){
    if(mode!=='tv')root.append(homeCategories());
    const banner=updateBanner();if(banner)root.append(banner);
    const recent=recentTitles(home?.items || []);
    const featured=recent.find(item=>item.backdrop || item.poster);
    if(mode!=='tv' && featured){
        const hero=el('section','home-feature');
        hero.append(img(featured.backdrop||featured.poster),el('div','home-feature-shade'));
        const caption=el('div','home-feature-copy');
        const watch=btn('Смотреть',()=>openItem(featured,featured.url,watch),'primary');
        const saved=()=>favorites.some(item=>item.url===featured.url);
        const save=btn('В избранное',()=>{},'secondary');
        const updateSave=()=>{
            save.textContent=saved()?'В избранном':'В избранное';
            save.setAttribute('aria-pressed',String(saved()));
        };
        save.onclick=()=>{
            favorites=saved()?favorites.filter(item=>item.url!==featured.url):[featured,...favorites];
            saveFavorites();updateSave();
        };
        updateSave();
        const actions=el('div','wrap');
        actions.append(watch,save);
        caption.append(el('h1','',featured.title),el('p','meta',meta(featured)),actions);
        hero.append(caption);root.append(hero);
    }
    const continued=viewings.filter(h=>!h.finished).slice(0,16);
    if(continued.length){
        const resume=continueGrid(continued,mode==='tv' && continued.length===1);
        root.append(shelf('Досмотреть',resume));
    }
    const showRecent=items=>{
        const rest=featured && items.length>1?items.filter(item=>searchKey(item)!==searchKey(featured)):items;
        return shelf('Новое в каталоге',grid(rest.length?rest:items),'Каталог','Весь каталог');
    };
    if(Cinema.tmdbEnabled()){
        const loading=skeleton(1);
        root.append(loading);
        request('tmdbNew',{}).then(data=>recentTitles(data.items)).catch(()=>[]).then(items=>{
            if(!loading.isConnected || token!==version)return;
            const available=items.length?items:recent;
            if(available.length)loading.replaceWith(showRecent(available));else loading.remove();
            settleFocus();
        });
    }else if(recent.length)root.append(showRecent(recent));
    const alreadyShown=new Set([...recent,...continued.map(item=>item.item)].map(searchKey));
    root.append(feedShelf('Фильмы','Фильмы',alreadyShown),feedShelf('Сериалы','Сериалы',alreadyShown));
    if(favorites.length)root.append(shelf('Избранное',grid(favorites.slice(0,16))));
    settleFocus();
}
function recentTitles(items,year=new Date().getFullYear()){
    return items.filter(item=>Number(item.year)===year)
        .concat(items.filter(item=>Number(item.year)===year-1)).slice(0,20);
}
function tmdbTitle(url){
    return /^https:\/\/www\.themoviedb\.org\/(movie|tv)\/([1-9]\d{0,8})$/.exec(url);
}
function skeleton(rows=2){
    const box=el('div','skeleton');
    box.setAttribute('aria-hidden','true');
    for(let s=0;s<rows;s++){
        if(rows>1)box.append(el('div','sk-title'));
        const row=el('div','sk-row');
        for(let i=0;i<8;i++){const c=el('div','sk-card');c.append(el('div','sk-art'),el('div','sk-line'),el('div','sk-line short'));row.append(c);}
        box.append(row);
    }
    return box;
}
function detailSkeleton(){
    const head=el('div','title-head');
    const info=el('div','title-info');
    info.append(el('div','sk-title'),el('div','sk-line short'),el('div','sk-line'));
    head.append(el('div','title-poster sk-art'),info);
    const box=skeleton(1);box.prepend(head);
    return box;
}
function cacheHome(data){
    try{localStorage.setItem('homeCache',JSON.stringify({root:data.root,items:data.items.slice(0,40),categories:data.categories||{},next:data.next||''}));}catch(_){}
}
async function refreshHome(){
    try{
        const data=await request('list',{mirror});
        acceptCatalog(data);home=data;cacheHome(data);
        if(tab==='home' && category==='Все' && !currentItem && !dialog && !menuOpen && !root.contains(document.activeElement))showHome();
    }catch(_){} // The saved catalogue stays on screen; the next start tries again.
}
function selectCategory(value) {
    if(value===category)return;
    category=value;drawChrome();window.scrollTo(0,0);
    showHome();
}
function shelf(title,region,moreCategory,moreLabel='Ещё') {
    const block=el('section','shelf-block');region.classList.add('row');
    const head=el('div','shelf-head');head.append(el('h2','shelf-title',title));
    if(moreCategory)head.append(btn(moreLabel,()=>selectCategory(moreCategory),'more-link'));
    block.append(head,region);return block;
}
function continueGrid(list,compact=false) {
    const region=SeansUI.grid(list.map(h=>{
        const position=h.position?'С '+clock(h.position):'Недавно открыто';
        const episode=compact && h.title?.match(/(\d+) сезон\s*,\s*(\d+) сери/i);
        const context=episode?'Сезон '+episode[1]+' · серия '+episode[2]:'';
        return {item:h.item,title:episode?h.item.title:h.title,focusId:h.page,meta:[context,position].filter(Boolean).join(' · '),
            progress:h.duration>0?h.position/h.duration:0,open:button=>openItem(h.item,h.page,button)};
    }));
    if(compact)region.classList.add('resume-compact');
    return region;
}
// Local profiles: everything below lives on this device only (localStorage and the app's own preferences).
function saveProfiles(list){localStorage.setItem('profiles',JSON.stringify(list));}
function profileName(){const p=profiles().find(x=>x.id===activeProfile());return p?p.name:'Зритель';}
function profileCard(){
    const card=el('section','profile');
    const name=profileName();
    const info=el('div','profile-info');
    const watched=viewings.length, finished=viewings.filter(v=>v.finished).length;
    const minutes=Math.round(viewings.reduce((sum,v)=>sum+(v.finished?(v.duration||v.position||0):(v.position||0)),0)/60000);
    info.append(el('h1','',name),el('p','note','Открыто: '+watched+' · Досмотрено: '+finished+' · В избранном: '+favorites.length+' · Просмотрено ≈ '+(minutes>=60?Math.floor(minutes/60)+' ч '+minutes%60+' мин':minutes+' мин')));
    const actions=el('div','wrap actions');
    actions.append(btn('Профили · '+profiles().length,profilesDialog),btn('Изменить имя',renameProfile),
        btn('Экспорт избранного',exportFavorites),btn('Импорт',importDialog),btn('Очистить историю',clearHistoryDialog));
    info.append(actions);card.append(info);return card;
}
function renameProfile(){
    beginDialog('profile','Как вас зовут?');
    const input=el('input','address');input.value=profileName();input.maxLength=40;input.setAttribute('aria-label','Имя');
    const save=btn('Сохранить',()=>{
        const name=input.value.trim() || 'Зритель';
        saveProfiles(profiles().map(p=>p.id===activeProfile()?{...p,name}:p));closeDialog();showLibrary();
    },'primary');
    input.onkeydown=e=>{if(e.key==='Enter')save.click();};
    modal.append(el('p','note','Имя хранится только на этом устройстве.'),input,save,btn('Отмена',closeDialog,'subtle'));focus(input);
}
function switchProfile(id){
    localStorage.setItem('activeProfile',id);Cinema.setProfile(id);
    favorites=readJson(localStorage.getItem(storeKey('favorites')),'[]');viewings=readJson(Cinema.history(),'[]');
    Cinema.syncFavorites(JSON.stringify(favorites));results=null;query='';searchDraft='';
    closeDialog();navigate('library');
}
function profilesDialog(){
    beginDialog('profiles','Профили');
    const list=profiles();
    for(const p of list){
        const b=btn('',()=>switchProfile(p.id),'option');
        b.append(el('strong','',(p.id===activeProfile()?'✓ ':'')+p.name),el('span','',p.id===activeProfile()?'Текущий профиль':'Переключиться'));
        modal.append(b);
    }
    const add=btn('+ Новый профиль',()=>{
        beginDialog('profiles','Новый профиль');
        const input=el('input','address');input.maxLength=40;input.placeholder='Имя';input.setAttribute('aria-label','Имя профиля');
        const create=btn('Создать',()=>{
            const name=input.value.trim();if(!name){input.focus();return;}
            const id='p'+Date.now().toString(36);
            saveProfiles([...profiles(),{id,name}]);switchProfile(id);
        },'primary');
        input.onkeydown=e=>{if(e.key==='Enter')create.click();};
        modal.append(el('p','note','У профиля своё избранное, история и «Досмотреть».'),input,create,btn('Назад',profilesDialog,'subtle'));focus(input);
    },'secondary section');
    modal.append(add);
    if(activeProfile()!=='main'){
        modal.append(btn('Удалить этот профиль',()=>{
            const id=activeProfile();Cinema.clearHistory();
            localStorage.removeItem('favorites@'+id);localStorage.removeItem('recentSearches@'+id);
            saveProfiles(profiles().filter(p=>p.id!==id));switchProfile('main');
        },'subtle section'));
    }
    modal.append(btn('Закрыть',closeDialog,'subtle'));focus(modal.querySelector('.option'));
}
// Favourites move between devices as a small JSON file: share it, then import it on the other device.
function exportFavorites(){
    const data=JSON.stringify({app:'seans',kind:'favorites',profile:profileName(),items:favorites},null,1);
    Cinema.shareText('Сеанс — избранное',data);
}
let fileImportTarget=null;
function importDialog(){
    beginDialog('import','Импорт избранного');
    const area=el('textarea','address import-text');area.rows=5;area.placeholder='Вставьте сюда экспортированный текст';
    const status=el('p','note','Выберите файл, который сохранили через «Экспорт», или вставьте его текст.');
    const pick=btn('Выбрать файл',()=>{
        fileImportTarget={token:++serial,button:pick};
        Cinema.pickImport(fileImportTarget.token);
    },'secondary');
    const add=btn('Добавить в избранное',()=>importResult(area.value,''),'primary');
    modal.append(status,pick,area,add,btn('Закрыть',closeDialog,'subtle'));focus(pick);
}
function importResult(text,error){
    const status=modal.querySelector('.note');
    if(error){if(status)status.textContent=error;return;}
    let items;
    try{const data=JSON.parse(text);items=Array.isArray(data)?data:data.items;}catch(_){items=null;}
    if(!Array.isArray(items)){if(status)status.textContent='Это не похоже на экспорт избранного «Сеанса».';return;}
    const known=new Set(favorites.map(f=>f.url));
    const added=items.filter(i=>i && typeof i.url==='string' && i.url.startsWith('https://') && typeof i.title==='string' && !known.has(i.url));
    favorites=[...favorites,...added];saveFavorites();
    closeDialog();showLibrary();
    root.prepend(note('Импорт готов','Добавлено: '+added.length+(items.length>added.length?' · уже были: '+(items.length-added.length):'')));
}
function finishFileImport(token,text,error){
    if(dialog==='import' && fileImportTarget?.token===token && fileImportTarget.button.isConnected){
        fileImportTarget=null;importResult(text,error);
    }
}
function clearHistoryDialog(){
    beginDialog('profile','Очистить историю?');
    const yes=btn('Очистить',()=>{Cinema.clearHistory();viewings=[];closeDialog();showLibrary();},'primary');
    modal.append(el('p','note','Пропадут «Досмотреть» и сохранённые позиции просмотра. Избранное останется.'),yes,btn('Отмена',closeDialog,'subtle'));focus(yes);
}
// Updates from the GitHub releases of the app: checked at start (at most every 6 hours) and from the settings.
let updateInfo=null;
async function checkUpdate(force=false){
    const beta=Cinema.betaUpdates();
    const last=+localStorage.getItem('updateCheckedAt') || 0;
    if(!force && Date.now()-last<6*3600e3 && updateInfo?.betaChannel===beta)return updateInfo;
    const info=await request('update',{beta});
    if(Cinema.betaUpdates()===beta){
        updateInfo=info;
        localStorage.setItem('updateCheckedAt',String(Date.now()));
    }
    return info;
}
function releaseNotes(markdown){
    const notes=el('div','release-notes');
    let list=null, paragraph=null;
    function inline(node,text){
        // Release bodies are remote text. Only create the formatting elements we support.
        const pattern=/\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`/g;
        let end=0;
        for(const match of text.matchAll(pattern)){
            node.append(document.createTextNode(text.slice(end,match.index)),
                el(match[3]?'code':'strong','',match[1]||match[2]||match[3]));
            end=match.index+match[0].length;
        }
        node.append(document.createTextNode(text.slice(end)));
    }
    for(const raw of markdown.split(/\r?\n/)){
        const line=raw.trim();
        const heading=line.match(/^#{1,6}\s+(.+)$/);
        const bullet=line.match(/^([-+*]|\d+[.)])\s+(.+)$/);
        if(bullet){
            const tag=bullet[1].length===1?'ul':'ol';
            if(list?.localName!==tag){list=el(tag);notes.append(list);}
            const item=el('li');inline(item,bullet[2]);list.append(item);paragraph=null;
            continue;
        }
        list=null;
        if(!line || heading){
            paragraph=null;
            if(heading){const title=el('h3');inline(title,heading[1]);notes.append(title);}
            continue;
        }
        if(!paragraph){paragraph=el('p');notes.append(paragraph);}
        else paragraph.append(document.createTextNode(' '));
        inline(paragraph,line);
    }
    return notes;
}
function releaseHistoryDialog(){
    beginDialog('update','История версий');
    const status=el('p','note','Загружаю выпуски…');
    const list=el('div','release-history');
    const actions=el('div','wrap update-actions');
    const done=btn('Закрыть',closeDialog,'subtle');
    const more=btn('Показать ещё',()=>load(),'subtle');
    more.hidden=true;
    actions.append(more,done);
    const rollbackNote=el('p','note','Чтобы установить более раннюю версию, сначала экспортируйте избранное, затем удалите «Сеанс». При удалении сбрасываются история и настройки.');
    rollbackNote.hidden=true;
    modal.append(status,rollbackNote,list,actions);
    let page=1;
    async function load(){
        more.disabled=true;
        try{
            const history=await request('releaseHistory',{page});
            if(!list.isConnected)return;
            status.textContent='Установлена версия '+history.current+'.';
            for(const entry of history.entries){
                const row=el('article','release-entry');
                const date=new Date(entry.date);
                const meta=[Number.isNaN(date.getTime())?'':date.toLocaleDateString('ru-RU'),
                    entry.beta?'Бета':'Стабильная',entry.order===0?'Установлена':''].filter(Boolean);
                row.append(el('h3','',entry.version),el('p','note',meta.join(' · ')));
                if(entry.notes){
                    const details=el('details');
                    details.append(el('summary','','Что изменилось'),releaseNotes(entry.notes));
                    row.append(details);
                }
                if(entry.url && entry.order!==0){
                    const older=entry.order<0;
                    if(older)rollbackNote.hidden=false;
                    const label=older?'Скачать APK для отката':'Установить '+entry.version;
                    const action=btn(label,async()=>{
                        action.disabled=true;action.textContent='Скачиваю…';result.textContent='';
                        try{
                            await request(older?'saveRelease':'install',{url:entry.url});
                            action.textContent=older?'Запрос на скачивание отправлен':'Открываю установщик…';
                        }catch(e){
                            action.disabled=false;action.textContent=label;
                            result.textContent=e.message;
                        }
                    },older?'subtle':'primary');
                    const result=el('p','note');
                    result.setAttribute('role','status');
                    row.append(action,result);
                }else if(!entry.url)row.append(el('p','note','APK для этого выпуска отсутствует.'));
                list.append(row);
            }
            page++;
            more.hidden=!history.more;more.textContent='Показать ещё';
            if(!list.children.length)status.textContent+=' Опубликованных выпусков нет.';
            if(page===2)focus(list.querySelector('summary,button')||done);
        }catch(e){
            if(list.isConnected){status.textContent=e.message;more.hidden=false;more.textContent='Повторить';}
        }finally{more.disabled=false;}
    }
    focus(done);
    load();
}
async function updateDialog(){
    beginDialog('update','Обновления');
    const status=el('p','note','Проверяю GitHub…');modal.append(status);
    const done=btn('Закрыть',closeDialog,'subtle'), actions=el('div','wrap update-actions');
    actions.append(btn('История версий',releaseHistoryDialog,'subtle'),done);modal.append(actions);
    try{
        const info=await checkUpdate(true);if(!status.isConnected)return;
        status.textContent='Установлена версия '+info.current+'. Канал: '+(info.betaChannel?'бета':'стабильный')+
            '. Последняя на GitHub: '+(info.latest || 'нет выпусков')+'.';
        if(info.newer){
            if(info.notes)actions.before(releaseNotes(info.notes));
            const go=btn('Скачать и установить '+info.latest,async()=>{
                go.disabled=true;go.textContent='Скачиваю…';
                try{await request('install',{url:info.url});go.textContent='Открываю установщик…';}
                catch(e){go.disabled=false;go.textContent='Повторить';status.textContent=e.message;}
            },'primary');
            actions.prepend(go);focus(go);
        }else{actions.before(el('p','note','Обновлений нет.'));focus(done);}
    }catch(e){if(status.isConnected){status.textContent=e.message;focus(done);}}
}
function updateBanner(){
    if(!updateInfo || !updateInfo.newer)return null;
    const b=btn((updateInfo.beta?'Доступна бета-версия ':'Доступна новая версия ')+updateInfo.latest+' · Обновить',updateDialog,'update-banner');return b;
}
// Opened from the Android TV "Play next" row: go straight to that title.
function openLaunch(){
    const raw=Cinema.takeLaunch();if(!raw)return;
    const launch=readJson(raw,'null');if(!launch || !launch.item)return;
    closeMenu(false);if(dialog && dialog!=='first')closeDialog();
    openItem(launch.item,launch.page,null);
}
function showContinue() {
    root.replaceChildren(el('h1','page-title','Досмотреть'));
    const continued=viewings.filter(it=>!it.finished);
    if(!continued.length){root.append(note('Пока нечего досматривать','Начните фильм или серию, и они появятся здесь с местом, где вы остановились.'));return;}
    root.append(continueGrid(continued),el('p','note section','Чтобы убрать что-то из списка, откройте карточку и нажмите «Убрать из „Досмотреть“».'));
    settleFocus();
}
function downloadSize(bytes){
    return new Intl.NumberFormat('ru-RU',{maximumFractionDigits:1}).format(bytes/1048576)+' МБ';
}
// Offline downloads: a queue of files. The page asks the native queue for a snapshot and redraws rows in place.
const downloadStates={waiting:'Ждёт сеть',running:'Скачивается',pausing:'Останавливаю',paused:'На паузе',
    error:'Ошибка',restart:'Файл на сервере изменился',ready:'Скачано'};
function downloadLabel(job){
    const pct=job.total && job.phase!=='ready'?' · '+Math.floor(job.bytes*100/job.total)+'%':'';
    const size=job.total?' · '+downloadSize(job.bytes)+(job.phase==='ready'?'':' из '+downloadSize(job.total)):'';
    const state=job.phase==='waiting' && job.unmetered?'Ждёт Wi-Fi':downloadStates[job.phase] || job.phase;
    return state+pct+size;
}
// Set by «Смотреть и скачать»; the next player launch asks to save the video offline.
let saveNext=false;
function consumeSave(){const value=saveNext;saveNext=false;return value;}
function playDownload(id,status){
    request('offlineDownload',{action:'play',id}).catch(error=>{if(status)status.textContent=error.message;});
}
// "Скачанное" shelf in «Моё»: finished files with total size, sorting and a filter when the list grows.
let offlineSort='new', offlineFilter='';
function renderOfflineShelf(shelf,data){
    if(!shelf?.isConnected)return;
    const ready=(data.jobs || []).filter(job=>job.phase==='ready');
    if(!ready.length){shelf.hidden=true;shelf.replaceChildren();return;}
    const total=ready.reduce((sum,job)=>sum+(job.total || 0),0);
    const head=el('div','shelf-head');
    head.append(el('h2','shelf-title','Скачанное'),el('span','note',ready.length+' · '+downloadSize(total)+(data.free?' · свободно '+downloadSize(data.free):'')));
    const controls=el('div','wrap offline-controls');
    for(const [id,label] of [['new','Сначала новые'],['name','По названию'],['size','По размеру']]){
        const b=btn(label,()=>{offlineSort=id;renderOfflineShelf(shelf,data);focus(shelf.querySelector('[aria-pressed=true]'));},'chip');
        b.setAttribute('aria-pressed',String(offlineSort===id));controls.append(b);
    }
    const list=el('div','offline-list');
    function draw(){
        const term=searchText(offlineFilter);
        const rows=ready.filter(job=>!term || searchText(job.title).includes(term)).sort((a,b)=>
            offlineSort==='name'?a.title.localeCompare(b.title,'ru'):offlineSort==='size'?(b.total-a.total):(b.created-a.created));
        list.replaceChildren(...rows.map(job=>{
            const row=el('div','offline-file');const status=el('p','note');status.setAttribute('role','status');
            row.append(el('h3','',job.title),el('p','note',downloadSize(job.total)),
                btn('Смотреть офлайн',()=>playDownload(job.id,status),'primary'),status);
            return row;
        }));
        if(!rows.length)list.append(el('p','note','Ничего не найдено.'));
    }
    const parts=[head,controls];
    if(ready.length>5){
        const filter=el('input','address offline-filter');filter.type='search';filter.placeholder='Найти в скачанном';
        filter.setAttribute('aria-label','Найти в скачанном');filter.value=offlineFilter;
        filter.oninput=()=>{offlineFilter=filter.value;draw();};
        parts.push(filter);
    }
    draw();
    shelf.replaceChildren(...parts,list);
    shelf.hidden=false;
}
function showDownloads(){
    root.replaceChildren(el('h1','page-title','Загрузки'));
    const summary=el('p','note download-summary');
    const list=el('div','download-list');
    const add=el('section','download-panel');
    root.append(summary,list,add);
    mountDownloadForm(add,()=>refresh());
    root.append(el('p','note section','Видео во встроенном плеере тоже можно скачать кнопкой «Скачать», если сайт отдаёт обычный MP4.'));
    const rows=new Map();
    let busy=false;
    async function act(id,action){
        try{await request('offlineDownload',{action,id});}catch(e){const r=rows.get(id);if(r)r.report.textContent=e.message;}
        refresh();
    }
    function draw(job){
        let r=rows.get(job.id);
        if(!r){
            const box=el('div','download-row');
            const name=el('p','download-title');const status=el('p','note');const progress=el('progress','download-progress');
            const report=el('p','note');report.setAttribute('role','status');const buttons=el('div','wrap download-buttons');
            box.append(name,status,progress,buttons,report);
            r={box,name,status,progress,buttons,report,phase:''};rows.set(job.id,r);
        }
        r.name.textContent=job.title;
        r.status.textContent=downloadLabel(job);
        r.progress.hidden=!job.total || job.phase==='ready';
        if(!r.progress.hidden){r.progress.max=job.total;r.progress.value=Math.min(job.bytes,job.total);}
        if(job.error && job.phase!=='ready')r.report.textContent=job.error;
        if(r.phase===job.phase)return r.box;
        r.phase=job.phase;
        const keepFocus=r.box.contains(document.activeElement);
        r.buttons.replaceChildren();
        if(job.phase==='ready')r.buttons.append(btn('Смотреть',()=>playDownload(job.id,r.report),'primary'));
        if(job.phase==='paused'||job.phase==='error')r.buttons.append(btn('Продолжить',()=>act(job.id,'resume'),'primary'));
        if(job.phase==='restart')r.buttons.append(btn('Скачать заново',()=>act(job.id,'restart'),'primary'));
        if(job.phase==='running'||job.phase==='waiting')r.buttons.append(btn('Пауза',()=>act(job.id,'pause'),'secondary'));
        const remove=btn('Удалить',()=>{
            const confirm=btn('Удалить файл',()=>act(job.id,'delete'),'secondary');
            r.buttons.replaceChildren(confirm,btn('Отмена',()=>{r.phase='';refresh();},'subtle'));focus(confirm);
        },'subtle');
        r.buttons.append(remove);
        if(keepFocus || (mode==='tv' && !root.contains(document.activeElement)))focus(r.buttons.querySelector('button'));
        return r.box;
    }
    async function refresh(){
        if(busy || !list.isConnected)return;
        busy=true;
        try{
            const data=await request('offlineDownload',{});
            if(!list.isConnected)return;
            const jobs=data.jobs || [];
            const active=jobs.filter(j=>j.phase!=='ready').length, ready=jobs.length-active;
            summary.textContent=jobs.length?'Активных: '+active+' · Скачано: '+ready+' · Свободно: '+downloadSize(data.free || 0):'Загрузок пока нет.';
            const ids=new Set(jobs.map(j=>j.id));
            for(const [id,r] of rows)if(!ids.has(id)){r.box.remove();rows.delete(id);}
            jobs.forEach((job,index)=>{
                const box=draw(job);
                if(list.children[index]!==box)list.insertBefore(box,list.children[index] || null);
            });
        }catch(e){summary.textContent=e.message;}
        finally{busy=false;}
    }
    refresh();
    const poll=setInterval(()=>{
        if(!list.isConnected){clearInterval(poll);return;}
        if([...rows.values()].some(r=>r.phase!=='ready' && r.phase!=='paused' && r.phase!=='error' && r.phase!=='restart'))refresh();
    },1500);
}
function mountDownloadForm(container,done){
    const form=el('form','download-form');
    const input=el('input');input.type='url';input.required=true;input.placeholder='https://…';input.setAttribute('aria-label','Прямая ссылка на MP4');
    const titleInput=el('input');titleInput.type='text';titleInput.maxLength=120;titleInput.placeholder='Название видео';titleInput.setAttribute('aria-label','Название видео');
    const network=el('label','note');const metered=el('input');metered.type='checkbox';
    network.append(metered,document.createTextNode(' Разрешить мобильную сеть'));
    const urlField=el('label','download-field');urlField.append(el('span','','Прямая ссылка на MP4'),input);
    const titleField=el('label','download-field');titleField.append(el('span','','Название (необязательно)'),titleInput);
    const start=btn('Добавить в загрузки',()=>{},'primary');start.type='submit';
    const report=el('p','note');report.setAttribute('role','status');
    form.onsubmit=async event=>{
        event.preventDefault();start.disabled=true;report.textContent='';
        try{
            await request('offlineDownload',{action:'start',url:input.value,title:titleInput.value,allowMetered:metered.checked});
            input.value='';titleInput.value='';done();
        }catch(e){report.textContent=e.message;}
        finally{start.disabled=false;}
    };
    form.append(urlField,titleField,network,start);
    container.append(el('h2','shelf-title','Добавить по ссылке'),form,report);
}
let librarySection='saved', profileExpanded=false;
function showLibrary() {
    root.replaceChildren(el('h1','page-title','Моё'));
    if(mode==='tv')root.append(profileCard());
    const tools=el('div','wrap library-tools section');
    tools.append(btn('Открыть видео с устройства',()=>Cinema.pickLocalVideo(),'secondary'),
        btn('Загрузки',()=>openSection('downloads'),'subtle'));
    if(mode!=='tv'){
        const controls=el('div','chips library-sections section');
        controls.setAttribute('aria-label','Разделы медиатеки');
        for(const [id,label] of [['saved','Избранное'],['offline','Скачанное'],['history','История']]){
            const toggle=btn(label,()=>{
                librarySection=id;showLibrary();focus(root.querySelector('.library-sections [aria-pressed=true]'));
            },'chip');
            toggle.setAttribute('aria-pressed',String(librarySection===id));
            controls.append(toggle);
        }
        root.append(controls);
        const profile=el('details','profile-disclosure section');
        profile.open=profileExpanded;
        profile.ontoggle=()=>{profileExpanded=profile.open;};
        profile.append(el('summary','','Профиль и данные'),profileCard());
        root.append(profile);
    }
    root.append(tools);
    if(mode==='tv' || librarySection==='offline'){
        const offline=el('section','section');
        offline.id='offline-shelf';
        offline.hidden=true;
        const empty=el('p','note section','Скачанных видео пока нет.');
        const error=el('p','note section','Не удалось проверить скачанные видео.');
        empty.hidden=mode==='tv';error.hidden=true;
        root.append(offline,empty,error);
        request('offlineDownload',{}).then(data=>{
            renderOfflineShelf(offline,data);
            empty.hidden=mode==='tv' || (data.jobs || []).some(job=>job.phase==='ready');
        }).catch(()=>{empty.hidden=true;error.hidden=mode==='tv';});
    }
    if(mode==='tv' || librarySection==='history'){
        const history=mode==='tv'?viewings.filter(it=>!it.finished):viewings;
        if(history.length)root.append(el('h2','shelf titleline',mode==='tv'?'Досмотреть':'История'),continueGrid(history));
        else if(mode!=='tv')root.append(el('p','note section','История просмотра пока пуста.'));
    }
    if(mode==='tv' || librarySection==='saved'){
        if(mode==='tv')root.append(el('h2','shelf titleline','Избранное'));
        if(favorites.length)root.append(grid(favorites));
        else root.append(note('Здесь будут ваши фильмы','Откройте карточку и нажмите «В избранное».'));
    }
}
function clock(ms) {const m=Math.floor(ms/60000),s=Math.floor(ms/1000)%60;return m+':'+String(s).padStart(2,'0');}
function refreshHistory(){
    viewings=readJson(Cinema.history(),'[]');
    if(currentItem && detail && !dialog){
        // Returning from the player: keep the viewer where they were instead of jumping to the top.
        const y=window.scrollY, active=document.activeElement, episode=active && active.dataset.episode, star=active && active.hasAttribute('data-star');
        showDetail(false);window.scrollTo(0,y);
        const again=episode?[...root.querySelectorAll('[data-episode]')].find(n=>n.dataset.episode===episode):star?root.querySelector('[data-star]'):null;
        focus(again || (mode==='tv' && root.querySelector('.primary')));
    }else if(tab==='library'&&!currentItem)showLibrary();
}
function partNumber(part) {
    const match=part && part.label.match(/\d+/);
    return match ? +match[0] : 0;
}
async function openItem(item,page,from,hint=null) {
    const torrent=page?.match(/#torrent-([a-f0-9]{40})-(\d+)$/i);
    if(torrent){
        const saved=viewings.find(row=>row.page===page);
        playLocalTorrent(item,page,saved?.title||item.title,torrent[1],Number(torrent[2]));
        return;
    }
    if(item.kind==='Видео' && item.url.startsWith('content://')){
        Cinema.resumeLocalVideo(item.url,item.title);
        return;
    }
    followFirstResult=false;
    if(!currentItem){returnScroll=window.scrollY;titleButton=from;}
    const token=++version;currentItem=item;detail=null;selected=0;activeEpisode='';sectionPage='';episodes=[];seasons=[];
    root.classList.remove('detail-page');
    root.replaceChildren(btn('‹ Назад',back,'subtle back'),detailSkeleton());window.scrollTo(0,0);
    try{
        const fallbackBase=item.kind==='Сериал' && new URL(item.url).origin!=='https://rukino.ru' &&
            page.match(/^(https:\/\/rukino\.ru\/series\/[1-9]\d*)\/season_[1-9]\d*\/episode_[1-9]\d*$/)?.[1];
        const tmdb=tmdbTitle(item.url);
        if(tmdb && !fallbackBase){
            const data=await request('tmdbTitle',{type:tmdb[1],id:tmdb[2]}).catch(()=>({}));
            if(token!==version)return;
            currentItem={...item,...data.item};
            detail={...data,page:item.url,players:[],seasons:[],episodes:[]};
            showDetail(true);return;
        }
        const d=await getDetail(page);if(token!==version)return;
        detail=fallbackBase?{...d,seriesCatalogBase:fallbackBase}:d;
        seasons=d.seasons;episodes=d.episodes;sectionPage='';activeEpisode='';
        if(!item.year && d.year)item.year=d.year;
        const seasonOf=page.match(/^(.*\/\d+-season\/)\d+-episode\//);
        if(d.activeSeason || d.activeEpisode){sectionPage=d.activeSeason || '';activeEpisode=d.activeEpisode || '';
        }else if(seasonOf){sectionPage=seasonOf[1];activeEpisode=page;
            const seasonData=await getDetail(sectionPage);if(token!==version)return;
            seasons=seasonData.seasons;episodes=seasonData.episodes;
        }else if(seasons.length){
            sectionPage=seasons[0].url;const seasonData=await getDetail(sectionPage);if(token!==version)return;episodes=seasonData.episodes;
        }
        if(hint && hint.episode){
            const season=seasons.find(s=>partNumber(s)===hint.season);
            if(season && sectionPage!==season.url){
                const seasonData=await getDetail(season.url);if(token!==version)return;
                detail=seasonData;sectionPage=season.url;episodes=seasonData.episodes;
            }
            const episode=season && episodes.find(ep=>partNumber(ep)===hint.episode);
            if(episode){
                const episodeData=await getDetail(episode.url);if(token!==version)return;
                detail=episodeData;activeEpisode=episode.url;
            }
        }
        showDetail(true);
    }catch(e){if(token===version){root.replaceChildren(btn('‹ Назад',back,'subtle back'));
        root.append(note('Не удалось открыть карточку',e.message,otherSites,'Другие источники'),btn('Повторить',()=>openItem(item,page,from,hint)));}}
}
// Episode chips show what was watched: ✓ finished, • started.
function markWatched(list){
    return list.map(ep=>{
        const seen=viewings.find(v=>v.page===ep.url);
        if(!seen)return ep;
        return Object.assign({},ep,{label:(seen.finished?'✓ ':'• ')+ep.label});
    });
}
// Called by the player when an episode ends and the countdown runs out: open the next episode with the same voice-over.
async function playNextEpisode(){
    if(!currentItem || !episodes.length)return;
    let index=episodes.findIndex(ep=>ep.url===activeEpisode);
    let next=episodes[index+1];
    if(!next){
        const s=seasons.findIndex(x=>x.url===sectionPage);
        const season=seasons[s+1];
        if(!season)return;
        await selectPart(season,true,{quiet:true});
        next=episodes[0];
        if(!next)return;
    }
    await selectPart(next,false,{quiet:true});
    if(seriesContext())playSeries(prefersExternal('video'));
}
async function selectPart(part,isSeason,options={}) {
    const token=++version;
    const loading=skeleton(1);
    const previous=root.querySelector('.part-loading');if(previous)previous.remove();
    loading.classList.add('part-loading');root.append(loading);
    try{
        const data=await getDetail(part.url);if(token!==version)return;
        const catalogBase=options.catalogBase || detail.seriesCatalogBase;
        detail=catalogBase?{...data,seriesCatalogBase:catalogBase}:data;
        if(options.parts){
            seasons=options.parts.seasons;
            episodes=options.parts.episodes;
            sectionPage=options.parts.sectionPage;
        }
        selected=0;
        if(isSeason){sectionPage=part.url;episodes=data.episodes;activeEpisode='';}
        else activeEpisode=part.url;
        showDetail(!isSeason);
        if(isSeason)focus(root.querySelector('[data-episode]'));
        // Season, then episode, then voice-over: picking an episode opens the voice-over list from every source.
        else if(seriesContext() && !options.quiet)otherSites();
    }catch(e){if(token===version)loading.replaceWith(el('p','note part-loading',e.message));}
}
function showDetail(moveFocus=false) {
    const item=currentItem,d=detail;
    root.replaceChildren(btn('‹ Назад',back,'subtle back'));
    // Title page: dimmed backdrop over the whole screen, poster on the left, facts and actions beside it.
    const bg=el('div','title-bg');bg.append(img(d.backdrop||item.poster));root.append(bg);
    root.classList.add('detail-page');
    const banner=el('div','title-head'),poster=el('div','title-poster'),h=el('div','title-info');
    poster.append(img(item.poster));
    if(item.kind==='Сериал' || seasons.length)poster.append(el('span','tag-tv','TV'));
    h.append(el('div','eyeline',meta(item)),el('h1','',item.title));
    const facts=el('div','facts');
    if(item.score)facts.append(el('span','fact rating',item.score));
    if(seasons.length)facts.append(el('span','fact','Сезонов: '+seasons.length));
    if(episodes.length)facts.append(el('span','fact','Серий: '+episodes.length));
    if(facts.childElementCount)h.append(facts);
    if(d.genres)h.append(el('p','genres',d.genres));
    banner.append(poster,h);root.append(banner);
    const body=el('div','detailbody');root.append(body);
    const actions=el('div','wrap actions');(mode==='tv'?h:body).append(actions);
    const hasEpisodeList=seasons.length>0 || episodes.length>0;
    const selectable=!hasEpisodeList || !!activeEpisode;
    let primary;
    const series=seriesContext();
    const movie=item.kind!=='Сериал' && !hasEpisodeList;
    const tmdb=tmdbTitle(item.url);
    if(item.kind==='Сериал'){
        const saved=!prefersExternal('torrent') && savedTorrent(item);
        const hint={season:series?.season || partNumber(seasons.find(entry=>entry.url===sectionPage))};
        const openReleases=()=>torrentDialog(item,item.year || d.year,hint);
        const torrentButton=btn(saved?'Выбранная раздача':'Раздачи',()=>{
            if(saved)localTorrentDialog(item,saved,openReleases,hint);
            else openReleases();
        },'secondary');
        actions.after(torrentButton);
    }
    if(movie || tmdb && !hasEpisodeList){
        actions.append(SeansUI.playActions('Смотреть',false,()=>otherSites()));
        primary=actions.querySelector('.primary');
    }else if(selectable && (d.players.length || series)) {
        const past=viewings.find(x=>x.page===d.page && x.position && !x.finished);
        const website=!series && isWebsite(d.players[selected]);
        const label=website?'Открыть плеер сайта':past?'Продолжить с '+clock(past.position):'Смотреть';
        actions.append(SeansUI.playActions(label,!website,play,!website && prefersExternal('video')));primary=actions.querySelector('.primary');
        if(!series && editionNote(d.players[selected]))body.append(el('p','edition-note',editionNote(d.players[selected])+' · RUTUBE'));
    }else if(selectable)body.append(el('p','section note','На этой странице не найден поддерживаемый плеер.'));
    else if(episodes.length){
        // A series opens on its season: offer the next episode right away instead of making the viewer hunt for it.
        const urls=new Set(episodes.map(ep=>ep.url));
        const last=viewings.find(x=>urls.has(x.page));
        let next=episodes[0], verb='Смотреть';
        if(last){
            const index=episodes.findIndex(ep=>ep.url===last.page);
            if(!last.finished){next=episodes[index];verb='Продолжить';}
            else if(episodes[index+1])next=episodes[index+1];
        }
        primary=btn('▶ '+verb+' · '+next.label,()=>selectPart(next,false),'primary');
        actions.append(primary);
    }
    if(!movie && (!tmdb || hasEpisodeList)){
        if(d.website)actions.append(btn('Открыть страницу Zona',()=>Cinema.play(JSON.stringify(item),JSON.stringify({page:d.page,title:d.title,players:[{label:'Zona',type:'site',url:d.website}]}),0,false)));
        const chosen=series && sourcePreferences(series).choice;
        const sourceLabel=series?(chosen?'Озвучка · '+chosen.label+(chosen.edition?' ✂':''):'Выбрать озвучку'):'Источник · '+sourceName(item.url);
        const sites=btn(sourceLabel,otherSites);sites.dataset.sites='';actions.append(sites);
    }
    if(series && !Cinema.maximumQuality()){
        const season=qualitySeason(series), saved=Cinema.savedQuality(season);
        if(saved>=-1){
            const label=saved===-1?'максимальное':saved===0?'по умолчанию':saved+'p';
            actions.append(btn('Качество · '+label,()=>{
                beginDialog('season-quality','Качество для сезона');
                modal.append(el('p','','Сохранено: '+label));
                const reset=btn('Снова спрашивать перед просмотром',()=>{
                    Cinema.forgetQuality(season);closeDialog();showDetail(true);
                },'option');
                modal.append(reset,btn('Закрыть',closeDialog,'subtle'));focus(reset);
            }));
        }
    }
    // Watch and keep: the same start as «Смотреть», but the player also puts a plain MP4 into the download queue.
    if(primary || movie || series)actions.append(btn('Смотреть и скачать',()=>{
        saveNext=true;
        if(movie || tmdb && !hasEpisodeList)otherSites();else if(series)playSeries(false);else play(false);
    },'secondary detail-download'));
    // Already downloaded: offer the local copy first.
    request('offlineDownload',{}).then(data=>{
        const job=(data.jobs || []).find(j=>j.phase==='ready' && (j.page===d.page || j.item && j.item.url===item.url && !hasEpisodeList));
        if(job && actions.isConnected)actions.prepend(btn('▶ Смотреть скачанное',()=>playDownload(job.id),'primary downloaded'));
    }).catch(()=>{});
    const resume=viewings.find(x=>!x.finished && (x.page===d.page || (x.item && x.item.url===item.url)));
    if(resume){
        const drop=btn('Убрать из «Досмотреть»',()=>{
            Cinema.forgetViewing(resume.page);viewings=viewings.filter(x=>x!==resume);showDetail();focus(root.querySelector('[data-star]'));
        });
        actions.append(drop);
    }
    const favorite=favorites.some(x=>x.url===item.url);
    const star=btn(favorite?'✓ В избранном':'+ В избранное',()=>{
        favorites=favorite?favorites.filter(x=>x.url!==item.url):[item,...favorites];
        saveFavorites();showDetail();focus(root.querySelector('[data-star]'));
    });star.dataset.star='';actions.append(star);
    if(seasons.length) {
        body.append(el('h3','section','Сезоны'),SeansUI.parts(seasons,sectionPage,true,selectPart));
    }
    if(episodes.length){
        body.append(el('h3','section','Серии'),SeansUI.parts(markWatched(episodes),activeEpisode,false,selectPart));
    }
    if(item.kind==='Сериал' && !seasons.length && !episodes.length)appendSeriesParts(item,d,body);
    if(activeEpisode)body.append(el('p','section',d.title));
    if(!movie && !series && d.players.length>1 && selectable){
        const source=btn('Плеер · '+d.players[selected].label,()=>sourceDialog(),'subtle section');body.append(source);
    }
    const about=el('section','section'), synopsis=el('p','synopsis',d.description || '');
    const aboutTitle=el('h3','',seasons.length || item.kind==='Сериал'?'О сериале':'О фильме');
    aboutTitle.hidden=synopsis.hidden=!d.description;
    about.hidden=!d.description;
    about.append(aboutTitle,synopsis);
    updateSynopsis(synopsis,d.description);
    if(d.cast?.length){about.hidden=false;about.append(el('h3','section','В ролях'),el('p','synopsis',d.cast.join(', ')));}
    if(d.trailer){about.hidden=false;about.append(btn('Смотреть трейлер',()=>Cinema.openTrailer(d.trailer),'secondary section'));}
    body.append(about);
    enrichDetail(item,d,poster,about,synopsis);
    if(moveFocus && mode==='tv')focus(primary || body.querySelector('[data-episode]') || star);
    function play(external){if(series){playSeries(external);return;}Cinema.play(JSON.stringify(item),JSON.stringify({page:d.page,title:activeEpisode ? d.title : item.title,players:d.players,saveOffline:consumeSave()}),selected,external);}
}
async function appendSeriesParts(item,original,body){
    const section=el('section','section');
    body.append(section);
    const exact=candidate=>candidate.kind==='Сериал' && item.year && String(item.year)===String(candidate.year) &&
        searchText(candidate.title)===searchText(item.title);
    const enabled=searchSites();
    let id=kinopoiskId(item,original);
    try{
        if(!id){
            const matches=(results?.sites || []).flatMap(site=>site.items).filter(exact);
            const antenna='https://antenna-tv.com';
            if(!matches.some(entry=>kinopoiskId(entry,null)) && enabled.includes(antenna)){
                const search=await titlesAt(antenna,item.title);
                matches.push(...search.items.filter(exact));
            }
            const ids=new Set(matches.map(entry=>kinopoiskId(entry,null)).filter(Boolean));
            if(ids.size===1)id=[...ids][0];
        }
        if(!id || !enabled.includes('https://rukino.ru') || !section.isConnected)return;
        const candidate={url:'https://rukino.ru/series/'+id};
        if(candidate.url===item.url)return;
        const show=await getDetail(candidate.url);
        if(!section.isConnected || show.page.replace(/\/$/,'')!==candidate.url || (!show.seasons.length && !show.episodes.length))return;
        linkSeries([item,candidate],id);
        let episodeRows=show.episodes;
        const firstSeason=show.seasons[0]?.url || show.activeSeason || '';
        const open=(part,isSeason)=>selectPart(part,isSeason,{catalogBase:candidate.url,
            parts:{seasons:show.seasons,episodes:episodeRows,sectionPage:firstSeason}});
        if(show.seasons.length){
            section.append(el('h3','','Сезоны'),SeansUI.parts(show.seasons,'',true,open));
        }
        if(!episodeRows.length && firstSeason){
            const first=await getDetail(firstSeason);
            episodeRows=first.episodes;
        }
        if(section.isConnected && episodeRows.length){
            section.append(el('h3','section',show.seasons.length?'Серии · '+show.seasons[0].label.toLowerCase():'Серии'),
                SeansUI.parts(markWatched(episodeRows),'',false,open));
        }
    }catch(_){
        if(section.isConnected && !section.querySelector('button')){
            section.append(btn('Повторить загрузку серий',()=>{section.remove();appendSeriesParts(item,original,body);},'secondary'));
        }
    }
}
function enrichDetail(item,d,poster,about,synopsis){
    const id=kinopoiskId(item,d);
    if(!id || !Cinema.metadataEnabled())return;
    if(!movieMetadata.has(id)){
        if(movieMetadata.size>=40)movieMetadata.delete(movieMetadata.keys().next().value);
        const lookup=request('metadata',{id});
        movieMetadata.set(id,lookup);
        lookup.then(data=>{
            if(!data.id && movieMetadata.get(id)===lookup)movieMetadata.delete(id);
        },()=>{
            if(movieMetadata.get(id)===lookup)movieMetadata.delete(id);
        });
    }
    const lookup=movieMetadata.get(id);
    lookup.then(data=>{
        if(!about.isConnected || movieMetadata.get(id)!==lookup || Number(data.id)!==Number(id))return;
        const cover=data.poster?.url;
        if(typeof cover==='string' && cover.startsWith('https://')){
            const image=img(cover);
            image.onload=()=>{const current=poster.querySelector('img');if(current)current.replaceWith(image);};
        }
        if(data.description){
            updateSynopsis(synopsis,data.description);
            about.hidden=synopsis.hidden=synopsis.previousElementSibling.hidden=false;
        }
        const cast=[...new Set((data.persons || []).filter(person=>person.enProfession==='actor' || person.profession==='актеры')
            .map(person=>person.name || person.enName).filter(Boolean))].slice(0,8);
        if(cast.length){about.hidden=false;about.append(el('h3','section','В ролях'),el('p','synopsis',cast.join(', ')));}
        const trailers=(data.videos?.trailers || []).filter(video=>typeof video.url==='string' &&
            /^https:\/\/(?:rutube\.ru|www\.rutube\.ru|vk\.com|vkvideo\.ru|www\.youtube\.com|youtube\.com|youtu\.be)\//.test(video.url));
        const trailer=trailers.find(video=>/^https:\/\/(?:rutube\.ru|www\.rutube\.ru|vk\.com|vkvideo\.ru)\//.test(video.url)) || trailers[0];
        if(trailer){about.hidden=false;about.append(btn('Смотреть трейлер',()=>Cinema.openTrailer(trailer.url),'secondary section'));}
    }).catch(()=>{});
}
function updateSynopsis(synopsis,text=''){
    synopsis.textContent=text;
    const previous=synopsis.nextElementSibling;
    if(previous?.classList.contains('synopsis-toggle'))previous.remove();
    synopsis.classList.remove('synopsis-collapsed');
    if(mode==='tv' || text.length<360)return;
    synopsis.classList.add('synopsis-collapsed');
    synopsis.id='film-synopsis';
    const more=btn('Читать полностью',()=>{
        const collapsed=synopsis.classList.toggle('synopsis-collapsed');
        more.textContent=collapsed?'Читать полностью':'Свернуть';
        more.setAttribute('aria-expanded',String(!collapsed));
    },'subtle synopsis-toggle');
    more.setAttribute('aria-controls',synopsis.id);
    more.setAttribute('aria-expanded','false');
    synopsis.after(more);
}
function sourceDialog(){
    beginDialog('sources','Источник видео');detail.players.forEach((p,i)=>modal.append(btn((i===selected?'✓ ':'')+[p.label,editionNote(p)].filter(Boolean).join(' · '),()=>{selected=i;closeDialog();showDetail(true);},'option')));
    modal.append(btn('Назад',closeDialog,'subtle'));focus(modal.querySelector('.option'));
}
function beginDialog(kind,title){
    if(!dialog)priorFocus=document.activeElement;
    dialog=kind;veil.dataset.kind=kind;veil.hidden=false;
    closeMenu(false);
    for(const n of [document.querySelector('header'),$('tabs'),root].filter(Boolean))n.inert=true;
    document.body.style.overflow='hidden';modal.replaceChildren();const h=el('h2','',title);h.id='modalTitle';
    if(kind!=='first'){
        const heading=el('div','modal-heading');
        const dismiss=btn('×',dismissDialog,'modal-dismiss');dismiss.setAttribute('aria-label','Закрыть');
        heading.append(h,dismiss);modal.append(heading);
    }else modal.append(h);
}
function dismissDialog(){
    if(dialog==='manage-sites'){finishSiteSettings();return;}
    if(dialog==='tiles' && tab==='settings'){settings();return;}
    closeDialog();
}
veil.addEventListener('click',event=>{
    if(event.target===veil && dialog && dialog!=='first')dismissDialog();
});
function closeDialog(){
    if(dialog==='first')return;
    dialog='';delete veil.dataset.kind;veil.hidden=true;modal.replaceChildren();document.body.style.overflow='';
    for(const n of [document.querySelector('header'),$('tabs'),root].filter(Boolean))n.inert=false;
    focus(priorFocus?.isConnected && !priorFocus.closest('#sidemenu') && priorFocus!==document.body?priorFocus:entry());priorFocus=null;
}
function applyMode(value) {
    mode=value;localStorage.setItem('mode',value);document.body.classList.toggle('tv',value==='tv');Cinema.layout(value==='tv');
    applyTiles();
}
// Tile layout chosen in the settings: posters per row (0 = automatic) and size of the captions.
function tileSettings(){const t=readJson(localStorage.getItem('tiles'),'{}');return {cols:+t.cols||0,size:['s','m','l'].includes(t.size)?t.size:'m'};}
const tileSizes={s:'Компактные',m:'Обычные',l:'Крупные'};
function tileLabel(){const t=tileSettings();return (t.cols?t.cols+' в ряду':'авто')+' · '+tileSizes[t.size].toLowerCase();}
function applyTiles(){
    const t=tileSettings(), body=document.body;
    body.classList.toggle('cols-fixed',!!t.cols);
    if(t.cols)body.style.setProperty('--cols',t.cols);else body.style.removeProperty('--cols');
    for(const s of ['s','m','l'])body.classList.toggle('tiles-'+s,t.size===s);
}
function tilesDialog(focusKey=''){
    beginDialog('tiles','Плитки');
    const t=tileSettings();
    function choose(change){localStorage.setItem('tiles',JSON.stringify({...tileSettings(),...change}));applyTiles();}
    modal.append(el('h3','section','Сколько в ряду'));
    const counts=el('div','wrap');
    const options=mode==='tv'?[0,4,5,6,7,8,9]:[0,2,3,4,5];
    for(const n of options){
        const b=btn(n?String(n):'Авто',()=>{choose({cols:n});tilesDialog('c'+n);},'chip'+(t.cols===n?' active':''));
        b.dataset.key='c'+n;b.setAttribute('aria-pressed',String(t.cols===n));counts.append(b);
    }
    modal.append(counts,el('h3','section','Размер'));
    const sizes=el('div','wrap');
    for(const s of ['s','m','l']){
        const b=btn(tileSizes[s],()=>{choose({size:s});tilesDialog('s'+s);},'chip'+(t.size===s?' active':''));
        b.dataset.key='s'+s;b.setAttribute('aria-pressed',String(t.size===s));sizes.append(b);
    }
    modal.append(sizes,btn('Готово',settings,'subtle section'));
    focus(modal.querySelector('[data-key="'+(focusKey || 'c'+t.cols)+'"]'));
    if(tab==='home' && !currentItem)showHome();else if(tab==='library' && !currentItem)showLibrary();
}
function modePicker(first) {
    beginDialog(first?'first':'mode','Как будете смотреть?');
    modal.append(SeansUI.modes(choose));if(!first)modal.append(btn('Назад',settings,'subtle'));
    const preferred=mode==='tv'||(!mode && Cinema.isTelevision())?'tv':'mobile';
    focus(modal.querySelector('[data-mode="'+preferred+'"]'));
    function choose(v){applyMode(v);dialog='mode';closeDialog();if(first){navigate('home');if(v==='tv')focus(entry());}else{drawChrome();settings();}}
}
function back() {
    if(menuOpen){closeMenu();return true;}
    if(dialog==='first')return false;
    if(dialog==='torrent-list'){otherSites();return true;}
    if(dialog==='manage-sites'){finishSiteSettings();return true;}
    if(dialog==='tiles' && tab==='settings'){settings();return true;}
    if(dialog){closeDialog();return true;}
    if(tab==='settings'){
        const previous=settingsReturn || {tab:'home',category:'Все'};
        settingsReturn=null;category=previous.category;navigate(previous.tab);
        if(mode==='tv')focus(entry());
        return true;
    }
    if(currentItem){
        const url=currentItem.url,scroll=returnScroll;currentItem=null;detail=null;navigate(tab);
        requestAnimationFrame(()=>{window.scrollTo(0,scroll);const b=[...root.querySelectorAll('.card')].find(n=>n.dataset.url===url || (titleButton && titleButton.dataset.focusId && titleButton.dataset.focusId===n.dataset.focusId));focus(b || entry());});
        return true;
    }
    if(tab!=='home'){navigate('home');focus(entry());return true;}
    if(category!=='Все'){selectCategory('Все');return true;}
    return false;
}
function moveFocus(key){
    const scope=dialog?modal:menuOpen?$('sidemenu'):document;
    const nodes=[...scope.querySelectorAll('button,input,select,textarea,summary')].filter(n=>!n.disabled && !n.closest('[inert], #sidemenu:not(.open)') && n.getClientRects().length);
    if(menuOpen && key==='ArrowRight'){closeMenu();return true;}
    const card=document.activeElement.closest('.card');
    if(mode==='tv' && !dialog && !menuOpen && key==='ArrowLeft' && card){
        const previous=card.previousElementSibling;
        if(previous?.matches('.card') && (card.parentElement.classList.contains('row') || previous.offsetTop===card.offsetTop)){
            previous.focus({preventScroll:true});reveal(previous);
        }else openMenu();
        return true;
    }
    const current=document.activeElement;if(!nodes.includes(current)){if(nodes[0])nodes[0].focus();return true;}
    const r=current.getBoundingClientRect(),vertical=key==='ArrowDown'||key==='ArrowUp',sign=(key==='ArrowRight'||key==='ArrowDown')?1:-1;
    const pos=(b,axis)=>axis?(b.top+b.bottom)/2:(b.left+b.right)/2;
    const choices=nodes.filter(n=>n!==current).map(n=>{
        const b=n.getBoundingClientRect(),dist=sign*(pos(b,vertical)-pos(r,vertical)),side=Math.abs(pos(b,!vertical)-pos(r,!vertical));
        const overlap=vertical? (b.right>r.left && b.left<r.right) : (b.bottom>r.top && b.top<r.bottom);
        return {n,dist,score:dist+side*(overlap ? 0.45 : 4)+(overlap?0:100)};
    }).filter(x=>x.dist>3).sort((a,b)=>a.score-b.score);
    if(choices.length){const next=choices[0].n;next.focus({preventScroll:true});reveal(next);}
    else if(vertical && !dialog && !menuOpen)window.scrollBy({top:sign*Math.round(window.innerHeight*0.45),behavior:'smooth'});
    else if(key==='ArrowLeft' && !dialog)openMenu();
    else if(key==='ArrowRight' && menuOpen)closeMenu();
    return true;
}
document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();back();return;}
    if(!e.key.startsWith('Arrow'))return;
    followFirstResult=false;
    if((e.target.tagName==='INPUT' || e.target.tagName==='TEXTAREA') && !e.target.readOnly && e.target.type!=='checkbox' && ['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();moveFocus(e.key);
});
if(mode==='tv'||mode==='mobile'){applyMode(mode);navigate('home');if(mode==='tv')focus(entry());}
else modePicker(true);
setTimeout(()=>checkUpdate().then(info=>{if(info.newer && tab==='home' && category==='Все' && !currentItem && !dialog)showHome();}).catch(()=>{}),4000);
setTimeout(openLaunch,300);
