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
const relatedHistory=[];
let similarFocusUrl='';
let settingsReturn=null, refreshSearchOnReturn=false;
// Profiles: favourites, searches and history belong to the active profile; the first profile keeps the old keys.
function activeProfile(){return localStorage.getItem('activeProfile') || 'main';}
function storeKey(name){const id=activeProfile();return id==='main'?name:name+'@'+id;}
function profiles(){const list=readJson(localStorage.getItem('profiles'),'[]');return list.length?list:[{id:'main',name:localStorage.getItem('profileName') || 'Зритель'}];}
let favorites=readJson(localStorage.getItem(storeKey('favorites')),'[]'), viewings=[];
let initialProfile, catalogEnabled;
function tmdbAvailable(){if(catalogEnabled===undefined)catalogEnabled=Cinema.tmdbEnabled();return catalogEnabled;}
function saveFavorites(){saveLocal(storeKey('favorites'),JSON.stringify(favorites));Cinema.syncFavorites(JSON.stringify(favorites));}
async function loadInitialProfile(){
    const profile=activeProfile();
    try{
        const data=await request('startupProfile',{profile,favorites});
        voiceSearchAvailable=!!data.voiceSearch;
        const voice=root.querySelector('.voice-button');
        if(voice)voice.hidden=!voiceSearchAvailable;
        if(typeof data.catalogEnabled==='boolean')catalogEnabled=data.catalogEnabled;
        if(profile!==activeProfile())return;
        viewings=data.history;
        if(tab==='library' && !currentItem && !root.contains(document.activeElement))showLibrary();
        else if(tab==='continue' && !currentItem && !root.contains(document.activeElement))showContinue();
    }catch(_){
        // Without the startup answer, ask the bridge directly so the mic button still appears.
        try{voiceSearchAvailable=Cinema.canVoiceSearch();const voice=root.querySelector('.voice-button');if(voice)voice.hidden=!voiceSearchAvailable;}catch(_){}
    }
}
function readJson(raw,fallback) { try {return JSON.parse(raw || fallback);} catch (_) {return JSON.parse(fallback);} }
function request(method,args) {
    const id=++serial;
    return new Promise((ok,no)=>{pending.set(id,{ok,no});Cinema.request(id,method,JSON.stringify(args));});
}
function reply(id,error,data,code){
    const cb=pending.get(id);if(!cb)return;
    pending.delete(id);
    if(error){cb.no(Object.assign(new Error(error),{code}));return;}
    try{cb.ok(JSON.parse(data));}
    catch(error){Cinema.logUiError('reply','SyntaxError');cb.no(error);}
}
function el(tag,cls,text) {
    const n=document.createElement(tag); if(cls)n.className=cls; if(text)n.textContent=text; return n;
}
function btn(label,fn,cls='secondary') {const b=el('button',cls,label); b.type='button';b.onclick=fn;return b;}
// Material Symbols outlines (Apache 2.0), drawn inline so every icon follows the text colour.
const iconPaths={
    logo:'M6 2h12a2 2 0 0 1 2 2v3a2 2 0 0 0 0 4v2a2 2 0 0 0 0 4v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3a2 2 0 0 0 0-4v-2a2 2 0 0 0 0-4V4a2 2 0 0 1 2-2zm4 5v10l7-5z',
    home:'M10 20v-6h4v6h5v-9h3L12 2 2 11h3v9z',
    catalog:'M3 5h18v14H3zm2 2v4h6V7zm8 0v4h6V7zm-8 6v4h6v-4zm8 0v4h6v-4z',
    search:'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z',
    phone:'M17 1H7a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3a2 2 0 0 0-2-2zm0 18H7V5h10z',
    mic:'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1a7 7 0 0 0 6-6.9z',
    check:'m9 16.17-4.17-4.17L3.41 13.41 9 19 21 7l-1.41-1.41z',
    play:'M8 5v14l11-7z',
    back:'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
    close:'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    download:'M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z',
    bookmark:'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2zm0 15-5-2.18L7 18V5h10v13z',
    bookmarked:'M17 3H7c-1.1 0-1.99.9-1.99 2L5 21l7-3 7 3V5c0-1.1-.9-2-2-2z',
    delete:'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    pause:'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
    retry:'M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
    chevron:'M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
    star:'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
    voice:'M9 13c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4zm6.08-10.94-1.68 1.69c.84 1.18.84 2.71 0 3.89l1.68 1.69c2.02-2.02 2.02-5.07 0-7.27zM20.07 2l-1.63 1.63c2.77 3.02 2.77 7.56 0 10.74L20.07 16c3.9-3.89 3.91-9.95 0-14z',
    source:'M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12zm-5-6-7 4V7z',
    torrent:'M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM17 13l-5 5-5-5h3V9h4v4h3z',
    quality:'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
    trailer:'M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z',
    external:'M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z',
    folder:'M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z',
    link:'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z',
    storage:'M17 1.01 7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99zM17 19H7V5h10v14z',
    add:'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
    settings:'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
    history:'M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z',
    movie:'M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z',
    anime:'M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5zM19 15l-1.25 2.75L15 19l2.75 1.25L19 23l1.25-2.75L23 19l-2.75-1.25L19 15z'
};
function icon(name){
    const box=el('span','icon');box.setAttribute('aria-hidden','true');
    box.innerHTML='<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="'+iconPaths[name]+'"/></svg>';
    return box;
}
// A button with an icon before its label; with label '' it becomes a round icon button named by aria-label.
function ibtn(name,label,fn,cls='secondary',aria=''){
    const b=btn('',fn,label?cls:'icon-button '+cls);b.prepend(icon(name));
    if(label)b.append(el('span','',label));
    b.setAttribute('aria-label',label || aria);
    return b;
}
// Secondary title actions: icon above a short label, an optional value line below.
function barBtn(name,label,fn,value=''){
    const b=btn('',fn,'bar-action');b.append(icon(name),el('span','',label));
    if(value)b.append(el('small','',value));
    b.setAttribute('aria-label',value?label+' · '+value:label);
    return b;
}
// Title row of a screen: back (phone, when given), the title, then icon actions.
function pageHeader(title,...actions){
    const head=el('div','page-head');
    head.append(el('h1','page-title',title),...actions.filter(Boolean));
    return head;
}
function settingsButton(){return ibtn('settings','',()=>openSection('settings'),'plain settings-shortcut','Настройки');}
function img(url,lazy=false) {
    const im=el('img');im.alt='';im.decoding='async';if(lazy)im.loading='lazy';
    if(url && url.startsWith('https://')) im.src=url; else im.hidden=true;
    im.onerror=()=>im.hidden=true; imageArrives(im); return im;
}
// Normalize TMDB URLs already stored in catalogue or profile data.
function tmdbImage(url,size){
    return typeof url==='string'?url.replace(
        /^(https:\/\/image\.tmdb\.org\/t\/p\/)(?:original|w\d+)(?=\/)/i,
        (_,prefix)=>prefix+size):'';
}
const meta=item=>[item.kind,item.year].filter(Boolean).join('  ·  ');
function reveal(n) {
    if(modal.contains(n)){n.scrollIntoView({block:'nearest',inline:'nearest'});return;}
    const r=n.getBoundingClientRect(), top=mode==='tv'?24:72;
    if(r.top<top || r.bottom>window.innerHeight-16)n.scrollIntoView({block:'center',inline:'nearest'});
    else n.scrollIntoView({block:'nearest',inline:'nearest'});
}
// A phone is driven by the finger: moving focus there only leaves a white frame on a card or a button
// (after «Назад», after a dialog closes). Focus follows the code on TV, and on a phone only while
// a keyboard or a remote is in use.
let keyboardNavigation=false;
document.addEventListener('keydown',event=>{
    if(['Tab','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))keyboardNavigation=true;
},true);
document.addEventListener('pointerdown',()=>{keyboardNavigation=false;},{capture:true,passive:true});
function focus(n) {
    if(!n)return;
    requestAnimationFrame(()=>{
        if(!n.isConnected || (dialog && !modal.contains(n)) || n.closest('[inert]'))return;
        if(mode!=='tv' && !keyboardNavigation && !(modal.contains(n) && n.matches('input,textarea'))){
            // Without a frame anywhere: a dialog still takes focus as a whole, so a screen reader starts in it.
            if(modal.contains(n) && !modal.contains(document.activeElement))modal.focus({preventScroll:true});
            else if(!modal.contains(n) && root.contains(document.activeElement))document.activeElement.blur();
            return;
        }
        n.focus({preventScroll:true});reveal(n);
    });
}
function focusable(scope,visible=true){
    return [...scope.querySelectorAll('button,input,select,textarea,summary,a[href],[tabindex]')].filter(n=>
        !n.disabled && n.type!=='hidden' && !n.closest('[inert], [hidden], [aria-hidden=true], #sidemenu:not(.open)') && (!visible || n.getClientRects().length));
}
function note(title,message,action,label='Повторить') {
    const n=el('section','message'); n.append(el('h2','',title));
    if(message)n.append(el('p','',message)); if(action)n.append(btn(label,action));return n;
}
const errorMessages={offline:'Нет подключения к интернету.',unavailable:'Сайт или сервер не отвечает.',empty:'Источник ничего не вернул.',
    torrentNoPeers:'Раздача не отвечает: у неё нет активных участников. Выберите другую раздачу.'};
function errorPhrase(error){
    return errorMessages[!navigator.onLine?'offline':error?.code] || errorMessages.unavailable;
}
function failure(error,retry,host=root){
    const block=note(errorPhrase(error),'',retry);
    block.setAttribute('role','alert');host.append(block);
    settleFocus();
}
function netBanner(){
    const chrome=$('chrome');
    let banner=$('offline-banner');
    if(!banner){
        banner=el('p','offline-banner','Нет подключения');
        banner.id='offline-banner';banner.setAttribute('role','status');banner.hidden=true;chrome.append(banner);
    }
    banner.hidden=navigator.onLine;
}
window.addEventListener('online',netBanner);
window.addEventListener('offline',netBanner);
window.addEventListener('error',event=>{
    if(event.error)Cinema.logUiError('script',event.error.name || 'Error');
});
window.addEventListener('unhandledrejection',event=>{
    Cinema.logUiError('promise',event.reason?.name || 'Error');
});
const categorySections={'Все':'home','Каталог':'catalog','Фильмы':'movies','Сериалы':'series','Аниме':'anime'};
function currentSection(){return tab==='home'?categorySections[category]:tab;}
// Entrance motion: for a moment after a screen opens, whatever lands in it rises into place.
// Later redraws (a favourite toggled, a download ticking) stay still.
let enterTimer=0, enterBack=false;
function animateEnter(){
    const backward=enterBack;
    root.classList.remove('enter','returning');
    clearTimeout(enterTimer);
    if(mode==='tv')return;
    requestAnimationFrame(()=>{
        root.classList.add('enter');root.classList.toggle('returning',backward);
        // Long enough for the staggered blocks of the page to settle.
        clearTimeout(enterTimer);enterTimer=setTimeout(()=>root.classList.remove('enter','returning'),900);
    });
}
function setTab(value,animate=true) {
    root.classList.remove('detail-page');
    if(animate)animateEnter();
    tab=value;detail=null;currentItem=null;relatedHistory.length=0;++version;
    document.body.dataset.tab=value;document.body.classList.remove('is-detail');
    drawChrome();
    window.scrollTo(0,0);
}
// The phone opens its menu from Home. On TV the left arrow opens the drawer.
let menuOpen=false, menuReturn=null;
function openMenu(){
    if(menuOpen || dialog)return;
    menuOpen=true;menuReturn=mode==='mobile'?document.querySelector('[data-tab=home]'):document.activeElement;
    drawMenu();root.inert=true;document.body.classList.add('menu-open');
    focus(document.querySelector('#sidemenu .on') || document.querySelector('#sidemenu button'));
}
function closeMenu(restore=true){
    if(!menuOpen)return;
    menuOpen=false;drawMenu();root.inert=false;document.body.classList.remove('menu-open');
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
    if(tab==='search' && !currentItem && $('title-query'))return $('title-query');
    return root.querySelector('.card') || root.querySelector('button:not(.back),input') ||
        document.querySelector(mode==='tv'?'#sidemenu [aria-current=page]':'[data-tab].on');
}
// The section already on screen: a second press only brings it back to the top, it does not reload it.
function sectionOpen(id){
    if(currentItem || dialog)return false;
    if(id==='search' || id==='library' || id==='continue' || id==='downloads' || id==='settings')return tab===id;
    return tab==='home' && categorySections[category]===id;
}
function openSection(id){
    closeMenu(false);
    if(sectionOpen(id)){
        window.scrollTo({top:0,behavior:motionQuiet()?'auto':'smooth'});
        if(mode==='tv')setTimeout(()=>focus(entry()),60);
        return;
    }
    if(id==='settings'){settings();return;}
    if(id==='search' || id==='library' || id==='continue' || id==='downloads'){navigate(id);}
    else{
        const next=Object.keys(categorySections).find(c=>categorySections[c]===id) || 'Все';
        const fresh=tab!=='home' || !!currentItem;
        if(fresh){category='Все';navigate('home');}
        if(next!=='Все')selectCategory(next,!fresh);else if(category!=='Все'){category='Все';showHome();drawChrome();}
    }
    if(mode==='tv')setTimeout(()=>focus(entry()),60);
}
function navigate(name,animate=true) {
    if(name==='settings' && tab!=='settings')settingsReturn={tab,category};
    setTab(name,animate);
    let token=version;
    function failed(error){
        Cinema.logUiError('render'+name,error?.name || 'Error');
        if(token!==version || tab!==name)return;
        const block=note('Не удалось открыть раздел','',()=>navigate(name,false));
        block.setAttribute('role','alert');root.replaceChildren(block);focus(block.querySelector('button'));
    }
    try{
        const pending=renderSection(name);
        token=version;
        if(pending && typeof pending.then==='function')return pending.catch(failed);
        return pending;
    }catch(error){failed(error);}
}
function renderSection(name){
    if(name==='home')return showHome();
    if(name==='search'){
        const rendered=showSearch();
        if(refreshSearchOnReturn){refreshSearchOnReturn=false;startSearch(query);}
        return rendered;
    }
    else if(name==='continue')showContinue();
    else if(name==='downloads')return showDownloads();
    else if(name==='settings')showSettings();
    else return showLibrary();
}
const shelfPosters=new Map();
let shelfPosterObserver;
function releaseShelfPoster(art){
    const url=shelfPosters.get(art);
    if(!url)return;
    shelfPosters.delete(art);shelfPosterObserver.unobserve(art);
    if(root.contains(art))art.append(img(url));
}
function queueShelfPoster(art,url){
    if(!('IntersectionObserver' in window)){art.append(img(url,true));return;}
    if(!shelfPosterObserver){
        shelfPosterObserver=new IntersectionObserver(entries=>{
            for(const entry of entries)if(entry.isIntersecting)releaseShelfPoster(entry.target);
        });
        // The document observer also drops targets from shelves removed on navigation.
        new MutationObserver(records=>{
            if(records.some(record=>record.removedNodes.length)){
                for(const target of shelfPosters.keys())if(!root.contains(target))releaseShelfPoster(target);
            }
        }).observe(root,{childList:true,subtree:true});
        root.addEventListener('focusin',event=>{
            const art=event.target.closest('.card')?.querySelector('.art');
            if(art)releaseShelfPoster(art);
        });
    }
    shelfPosters.set(art,url);shelfPosterObserver.observe(art);
}
function posterGrid(entries=[],placeholders=0,visiblePosters=false){
    const host=el('div','grid');
    host.visiblePosters=visiblePosters;
    updatePosterGrid(host,entries,placeholders);
    return host;
}
function updatePosterGrid(host,entries,placeholders=0){
    const cards=new Map([...host.children].filter(n=>n.dataset.key).map(n=>[n.dataset.key,n]));
    const active=document.activeElement;
    const children=entries.map(({item,title,meta,focusId,open,progress})=>{
        const key=focusId || item.url;
        const card=cards.get(key) || btn('',null,'card');
        const name=title || item.title;
        const src=tmdbImage(item.poster,'w342');
        const signature=JSON.stringify([item.url,name,src,item.kind,item.score,meta,progress,focusId]);
        card.onclick=()=>open(card);
        if(card.dataset.signature===signature)return card;
        card.dataset.signature=signature;
        card.dataset.key=key;card.dataset.url=item.url;
        if(focusId)card.dataset.focusId=focusId;else delete card.dataset.focusId;
        const details=[name,meta,item.score?'Оценка '+item.score:'',progress>0?'Просмотрено '+Math.min(100,Math.round(progress*100))+'%':''];
        card.setAttribute('aria-label',details.filter(Boolean).join(', '));
        const art=el('span','art'), fallback=el('span','art-fallback',name.slice(0,1));
        fallback.setAttribute('aria-hidden','true');art.append(fallback);
        if(src.startsWith('https://')){
            if(host.visiblePosters)queueShelfPoster(art,src);
            else art.append(img(src,true));
        }
        if(item.kind==='Сериал'){
            const marker=el('span','tag-tv','TV');marker.setAttribute('aria-hidden','true');art.append(marker);
        }
        if(item.score)art.append(el('span','score',item.score));
        if(progress>0){
            const bar=el('span','progress'), fill=el('i');
            const percent=Math.min(100,Math.round(progress*100));
            bar.setAttribute('aria-hidden','true');
            fill.style.width=percent+'%';bar.append(fill);art.append(bar);
        }
        card.replaceChildren(art,el('strong','',name),el('small','',meta));
        return card;
    });
    const existing=[...host.children].filter(n=>!n.dataset.key);
    for(let i=0;i<placeholders;i++){
        const placeholder=existing[i] || el('div');
        if(!existing[i]){
            placeholder.setAttribute('aria-hidden','true');
            placeholder.append(el('div','sk-art'),el('div','sk-line'),el('div','sk-line short'));
        }
        children.push(placeholder);
    }
    children.forEach((child,i)=>{
        if(host.children[i]!==child)host.insertBefore(child,host.children[i] || null);
    });
    while(host.children.length>children.length)host.lastElementChild.remove();
    if(active?.isConnected && host.contains(active) && document.activeElement!==active)active.focus({preventScroll:true});
}
function grid(items,staged=false) {
    const entries=items.map(item=>({item,meta:meta(item),open:button=>openItem(item,item.url,button)}));
    return staged?shelfGrid(entries):posterGrid(entries);
}
function shelfGrid(entries){
    // Fill one viewport of the horizontal shelf before adding the cards beyond it.
    const batch=8;
    const host=posterGrid(entries.slice(0,batch),0,true);
    if(entries.length>batch)host.ready=(async()=>{
        for(let end=batch*2;end<entries.length+batch;end+=batch){
            await afterFrame();
            if(!host.isConnected)return;
            updatePosterGrid(host,entries.slice(0,end));
        }
    })();
    return host;
}
async function getDetail(url) {
    if(detailCache.has(url)){const hit=detailCache.get(url);detailCache.delete(url);detailCache.set(url,hit);return hit;}
    const data=await request('detail',{url});
    if(detailCache.size>=40)detailCache.delete(detailCache.keys().next().value);
    detailCache.set(url,data);return data;
}
let firstHome=true;
const afterFrame=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
async function showHome() {
    const token=++version;
    root.replaceChildren();
    if(category!=='Все'){
        if(mode!=='tv'){root.append(homeCategories());slidePill(root.querySelector('.home-categories'),'home');}
        if(category==='Аниме')showAnime(token);else showFeed(category,token);
        return;
    }
    if(!home){
        // Start from the catalogue saved last time, then refresh it quietly; skeleton cards while nothing is known.
        const cached=readJson(localStorage.getItem('homeCache'),'null');
        if(cached && cached.root===mirror && Array.isArray(cached.items) && cached.items.length){
            home=cached;
            initialProfile.then(afterFrame).then(refreshHome);
        }
        else{
            root.append(skeleton(2,{home:true}));
            try {const data=await catalogWithFallback(token);if(token!==version)return;home=data;cacheHome(data);}
            catch(e){
                if(token===version){
                    root.replaceChildren();
                    if(tmdbAvailable())showShelves(token);else failure(e,showHome);
                }
                return;
            }
        }
    }
    if(token!==version)return;
    root.replaceChildren();
    return showShelves(token);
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
    // The strip sticks to the top while the shelves scroll under it; the logo bar above scrolls away.
    const strip=el('div','home-tabs');strip.append(row);
    return strip;
}
let genreShelvesRequest;
function genreShelvesEnabled(){return localStorage.getItem('genreShelves')!=='false';}
async function appendGenreShelves(token){
    if(!tmdbAvailable() || !genreShelvesEnabled())return;
    if(!genreShelvesRequest)genreShelvesRequest=request('tmdbGenres',{}).catch(()=>{genreShelvesRequest=null;return null;});
    const data=await genreShelvesRequest;
    for(const genre of data?.shelves || []){
        await afterFrame();
        if(token!==version)return;
        root.append(shelf(genre.title,grid(genre.items,true)));
        settleFocus();
    }
}
async function showShelves(token){
    const opening=firstHome;
    firstHome=false;
    if(mode!=='tv'){root.append(homeCategories());slidePill(root.querySelector('.home-categories'),'home');}
    const banner=updateBanner();if(banner)root.append(banner);
    const recent=recentTitles(home?.items || []);
    const featured=recent.find(item=>item.backdrop || item.poster);
    if(mode!=='tv' && featured){
        const hero=el('section','home-feature');
        const artwork=featured.backdrop?tmdbImage(featured.backdrop,'w1280'):tmdbImage(featured.poster,'w342');
        hero.append(el('div','home-feature-shade'));
        if(opening)afterFrame().then(()=>{
            if(hero.isConnected && token===version)hero.prepend(img(artwork));
        });
        else hero.prepend(img(artwork));
        const caption=el('div','home-feature-copy');
        const watch=ibtn('play','Смотреть',()=>openItem(featured,featured.url,watch),'primary');
        const saved=()=>favorites.some(item=>item.url===featured.url);
        const save=ibtn('bookmark','',()=>{},'','В избранное');
        const updateSave=()=>{
            save.firstChild.replaceWith(icon(saved()?'bookmarked':'bookmark'));
            save.setAttribute('aria-label',saved()?'В избранном':'В избранное');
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
    if(opening){
        if(mode==='tv')root.append(skeleton(1));
        await initialProfile;
        if(token!==version)return;
        if(mode==='tv')root.querySelector('.skeleton')?.remove();
    }
    const continued=latestPerTitle(viewings.filter(h=>!h.finished)).slice(0,16);
    if(continued.length){
        const resume=continueGrid(continued,mode==='tv' && continued.length===1,true);
        root.append(shelf('Досмотреть',resume));
    }
    settleFocus();
    await afterFrame();
    if(token!==version)return;
    const showRecent=items=>{
        const rest=featured && items.length>1?items.filter(item=>searchKey(item)!==searchKey(featured)):items;
        return endlessShelf('Новое в каталоге',rest.length?rest:items,featured);
    };
    if(tmdbAvailable()){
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
    for(const name of ['Фильмы','Сериалы']){
        await afterFrame();
        if(token!==version)return;
        root.append(feedShelf(name,name,alreadyShown));
    }
    if(favorites.length){
        await afterFrame();
        if(token!==version)return;
        root.append(shelf('Избранное',grid(favorites.slice(0,16),true)));
    }
    settleFocus();
    appendGenreShelves(token);
}
// «Новое в каталоге» without a «Все» link: reaching the end of the row loads the next catalogue page.
function endlessShelf(title,items,featured){
    const shown=new Set(items.map(searchKey));if(featured)shown.add(searchKey(featured));
    let list=items.slice(), page=home?.next || '', busy=false, empty=0;
    const entries=()=>list.map(item=>({item,meta:meta(item),open:button=>openItem(item,item.url,button)}));
    const host=shelfGrid(entries());
    const block=shelf(title,host);
    async function more(){
        if(busy || !page || !host.isConnected)return;
        busy=true;
        try{
            const data=await catalogPage(mirror,page);
            page=data.next && data.next!==page?data.next:'';
            const fresh=recentTitles(data.items || [],undefined,Infinity).filter(item=>!shown.has(searchKey(item)));
            fresh.forEach(item=>shown.add(searchKey(item)));
            if(fresh.length){empty=0;list=list.concat(fresh);updatePosterGrid(host,entries());}
            else if(++empty>=3)page='';
        }catch(_){page='';}
        busy=false;
        if(host.isConnected && host.scrollWidth-host.scrollLeft-host.clientWidth<host.clientWidth)more();
    }
    const nearEnd=()=>{if(host.scrollWidth-host.scrollLeft-host.clientWidth<host.clientWidth)more();};
    host.addEventListener('scroll',nearEnd,{passive:true});
    host.addEventListener('focusin',nearEnd);
    return block;
}
function recentTitles(items,year=new Date().getFullYear(),limit=20){
    return items.filter(item=>Number(item.year)===year)
        .concat(items.filter(item=>Number(item.year)===year-1)).slice(0,limit);
}
function tmdbTitle(url){
    return /^https:\/\/www\.themoviedb\.org\/(movie|tv)\/([1-9]\d{0,8})$/.exec(url);
}
// Loading placeholders repeat the shapes of the screen they stand for, so nothing jumps when it arrives.
// skeleton(): poster shelves with their headings; {home:true} adds the phone's category capsule and the big
// cover; {list:true} draws the phone's search rows instead of posters.
function skeleton(rows=2,{home=false,list=false}={}){
    const box=el('div','skeleton');
    box.setAttribute('aria-hidden','true');
    const phone=mode!=='tv';
    if(home && phone){
        const tabs=el('div','sk-tabs');
        for(let i=0;i<5;i++)tabs.append(el('div','sk-pill'));
        const hero=el('div','sk-hero'), copy=el('div','sk-hero-copy');
        copy.append(el('div','sk-title sk-name'),el('div','sk-line short'),el('div','sk-button wide'));
        hero.append(copy);box.append(tabs,hero);
    }
    if(list && phone){
        for(let i=0;i<6;i++){
            const row=el('div','sk-list-row'), text=el('div','sk-list-text');
            text.append(el('div','sk-line'),el('div','sk-line short'));
            row.append(el('div','sk-art'),text);box.append(row);
        }
        return box;
    }
    for(let s=0;s<rows;s++){
        if(rows>1 || home)box.append(el('div','sk-title'));
        const row=el('div','sk-row');
        for(let i=0;i<8;i++){const c=el('div','sk-card');c.append(el('div','sk-art'),el('div','sk-line'),el('div','sk-line short'));row.append(c);}
        box.append(row);
    }
    return box;
}
// Mirrors the title page: on a phone the centred poster, name, facts and genres, the wide «Смотреть» and the
// square tiles under it, then the description; on a TV the poster beside the facts with the buttons under them.
function detailSkeleton(){
    const box=el('div','skeleton detail-skeleton');
    const head=el('div','title-head');
    const info=el('div','title-info');
    const facts=el('div','sk-facts'), genres=el('div','sk-genres');
    for(let i=0;i<3;i++)facts.append(el('div','sk-fact'));
    for(let i=0;i<3;i++)genres.append(el('div','sk-pill'));
    const buttons=el('div','sk-buttons'), bar=el('div','sk-bar');
    buttons.append(el('div','sk-button wide'));
    for(let i=0;i<3;i++)bar.append(el('div','sk-action'));
    info.append(el('div','sk-title sk-name'),facts,genres);
    head.append(el('div','title-poster sk-art'),info);
    box.append(head);
    if(mode==='tv')info.append(buttons,bar);else box.append(buttons,bar);
    const about=el('div','sk-about');
    about.append(el('div','sk-title'));
    for(let i=0;i<4;i++)about.append(el('div','sk-line'+(i===3?' short':'')));
    box.append(about);
    return box;
}
function cacheHome(data){
    try{saveLocal('homeCache',JSON.stringify({root:data.root,items:data.items.slice(0,40),categories:data.categories||{},next:data.next||''}));}catch(_){}
}
let cacheGeneration=0;
async function refreshHome(){
    const generation=cacheGeneration, site=mirror;
    try{
        const data=await catalogPage(site);
        if(site!==mirror || generation!==cacheGeneration)return;
        acceptCatalog(data);home=data;cacheHome(data);
    }catch(error){
        // The saved catalogue stays on screen while another mirror is found quietly for the next visit.
        if(error.code==='offline' || site!==mirror || generation!==cacheGeneration)return;
        try{
            const data=await firstAvailableCatalog(healthyFirst(knownSites().filter(s=>s!==site)),null,error);
            if(site!==mirror || generation!==cacheGeneration)return;
            acceptCatalog(data);Cinema.setMirror(data.root);mirror=data.root;home=data;cacheHome(data);
        }catch(_){} // Every mirror is down; the next start tries again.
    }
}
function selectCategory(value,slide=true) {
    if(value===category)return;
    const names=Object.keys(categorySections);
    if(slide && tab==='home' && !currentItem)slideContent(names.indexOf(value)>names.indexOf(category));
    category=value;drawChrome();window.scrollTo(0,0);
    showHome();
}
function shelf(title,region,moreCategory,moreLabel='Ещё') {
    const block=el('section','shelf-block');region.classList.add('row');
    const head=el('div','shelf-head');head.append(el('h2','shelf-title',title));
    if(moreCategory){const more=btn(moreLabel,()=>selectCategory(moreCategory),'more-link');more.append(icon('chevron'));head.append(more);}
    block.append(head,region);return block;
}
function continueGrid(list,compact=false,staged=false) {
    const entries=list.map(h=>{
        const position=h.position?'С '+clock(h.position):'Недавно открыто';
        const episode=compact && h.title?.match(/(\d+) сезон\s*,\s*(\d+) сери/i);
        const context=episode?'Сезон '+episode[1]+' · серия '+episode[2]:'';
        return {item:h.item,title:episode?h.item.title:h.title,focusId:h.page,meta:[context,position].filter(Boolean).join(' · '),
            progress:h.duration>0?h.position/h.duration:0,open:button=>openItem(h.item,h.page,button)};
    });
    const region=staged?shelfGrid(entries):posterGrid(entries);
    if(compact)region.classList.add('resume-compact');
    return region;
}
// Local profiles: everything below lives on this device only (localStorage and the app's own preferences).
function saveProfiles(list){saveLocal('profiles',JSON.stringify(list));}
function profileName(){const p=profiles().find(x=>x.id===activeProfile());return p?p.name:'Зритель';}
function profileStats(){
    const watched=viewings.length, finished=viewings.filter(v=>v.finished).length;
    const minutes=Math.round(viewings.reduce((sum,v)=>sum+(v.finished?(v.duration||v.position||0):(v.position||0)),0)/60000);
    const time=minutes>=60?Math.floor(minutes/60)+' ч '+minutes%60+' мин':minutes+' мин';
    return 'Открыто '+watched+' · досмотрено '+finished+' · '+time;
}
// Profile and data: one sheet instead of a row of buttons on the library screen.
function profileSheet(){
    beginDialog('profile',profileName());
    modal.append(el('p','note',profileStats()+' · в избранном '+favorites.length));
    const rows=[['Профили',profiles().length>1?'Профилей: '+profiles().length:'Добавить профиль для другого зрителя',profilesDialog],
        ['Изменить имя','Хранится только на этом устройстве',renameProfile],
        ['Экспорт избранного','Отправить файл на другое устройство',exportFavorites],
        ['Импорт избранного','Добавить из файла или текста',importDialog],
        ['Резервная копия профиля','Избранное, история, позиции и настройки',exportProfile],
        ['Восстановить профиль','Открыть JSON-копию',importProfile],
        ['Очистить историю','«Досмотреть» и позиции просмотра',clearHistoryDialog]];
    for(const [title,hint,fn] of rows){
        const b=btn('',fn,'option');b.append(el('strong','',title),el('span','',hint));modal.append(b);
    }
    focus(modal.querySelector('.option'));
}
function renameProfile(){
    beginDialog('profile','Как вас зовут?');
    const input=el('input','address');input.value=profileName();input.maxLength=40;input.setAttribute('aria-label','Имя');remoteInput(input);
    const save=btn('Сохранить',()=>{
        const name=input.value.trim() || 'Зритель';
        saveProfiles(profiles().map(p=>p.id===activeProfile()?{...p,name}:p));closeDialog();showLibrary();
    },'primary');
    input.onkeydown=e=>{if(e.key==='Enter')save.click();};
    modal.append(el('p','note','Имя хранится только на этом устройстве.'),input,save,btn('Отмена',closeDialog,'subtle'));focus(input);
}
function switchProfile(id){
    saveLocal('activeProfile',id);Cinema.setProfile(id);
    favorites=readJson(localStorage.getItem(storeKey('favorites')),'[]');viewings=readJson(Cinema.history(),'[]');
    Cinema.syncFavorites(JSON.stringify(favorites));results=null;query='';searchDraft='';
    closeDialog();navigate('library');
}
function profilesDialog(){
    beginDialog('profiles','Профили');
    const list=profiles();
    for(const p of list){
        const b=btn('',()=>switchProfile(p.id),'option');
        b.append(el('strong','',p.name),el('span','',p.id===activeProfile()?'Текущий профиль':'Переключиться'));
        b.setAttribute('aria-pressed',String(p.id===activeProfile()));
        modal.append(b);
    }
    const add=ibtn('add','Новый профиль',()=>{
        beginDialog('profiles','Новый профиль');
        const input=el('input','address');input.maxLength=40;input.placeholder='Имя';input.setAttribute('aria-label','Имя профиля');remoteInput(input);
        const create=btn('Создать',()=>{
            const name=input.value.trim();if(!name){input.focus();return;}
            const id='p'+Date.now().toString(36);
            saveProfiles([...profiles(),{id,name}]);switchProfile(id);
        },'primary');
        input.onkeydown=e=>{if(e.key==='Enter')create.click();};
        modal.append(el('p','note','У профиля своё избранное, история и «Досмотреть».'),input,create,btn('Отмена',profilesDialog,'subtle'));focus(input);
    },'secondary section');
    modal.append(add);
    if(activeProfile()!=='main'){
        modal.append(btn('Удалить этот профиль',()=>{
            const id=activeProfile();Cinema.clearHistory();
            localStorage.removeItem('favorites@'+id);localStorage.removeItem('recentSearches@'+id);
            saveProfiles(profiles().filter(p=>p.id!==id));switchProfile('main');
        },'danger section'));
    }
    focus(modal.querySelector('.option'));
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
    area.setAttribute('aria-label','Текст избранного');remoteInput(area);
    const status=el('p','note','Выберите файл, который сохранили через «Экспорт», или вставьте его текст.');
    const pick=btn('Выбрать файл',()=>{
        fileImportTarget={token:++serial,button:pick};
        Cinema.pickImport(fileImportTarget.token);
    },'secondary');
    const add=btn('Добавить в избранное',()=>importResult(area.value,''),'primary');
    modal.append(status,pick,area,add);focus(pick);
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
    if(fileImportTarget?.token!==token)return;
    const target=fileImportTarget;fileImportTarget=null;
    if(target.button.isConnected)(target.apply || importResult)(text,error);
}
function clearHistoryDialog(){
    beginDialog('profile','Очистить историю?');
    const yes=btn('Очистить историю',()=>{Cinema.clearHistory();viewings=[];closeDialog();showLibrary();},'danger');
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
        saveLocal('updateCheckedAt',String(Date.now()));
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
    const done=ibtn('history','История версий',releaseHistoryDialog,'secondary'), actions=el('div','wrap update-actions');
    actions.append(done);modal.append(actions);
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
    const b=btn('',updateDialog,'update-banner');
    b.append(icon('download'),el('span','',(updateInfo.beta?'Доступна бета-версия ':'Доступна версия ')+updateInfo.latest+'. Обновить'));return b;
}
// Opened from the Android TV "Play next" row: go straight to that title.
function openLaunch(){
    if(dialog==='first')return;
    const raw=Cinema.takeLaunch();if(!raw)return;
    const launch=readJson(raw,'null');if(!launch)return;
    closeMenu(false);if(dialog && dialog!=='first')closeDialog();
    if(launch.section==='downloads')openSection('downloads');
    else if(launch.item)openItem(launch.item,launch.page,null);
}
function showContinue() {
    root.replaceChildren(pageHeader('Досмотреть'));
    const continued=latestPerTitle(viewings.filter(it=>!it.finished));
    if(!continued.length){root.append(empty('history','Пока нечего досматривать','Начните фильм или серию, и они появятся здесь с местом, где вы остановились.'));return;}
    root.append(continueGrid(continued),el('p','note section','Чтобы убрать что-то из списка, откройте карточку и нажмите «Убрать из „Досмотреть“».'));
    settleFocus();
}
function downloadSize(bytes){
    const gb=bytes>=1073741824, value=bytes/(gb?1073741824:1048576);
    return new Intl.NumberFormat('ru-RU',{maximumFractionDigits:value<10?1:0}).format(value)+(gb?' ГБ':' МБ');
}
// An empty screen: a quiet icon, what is missing and how to fill it.
function empty(name,title,text,action){
    const box=el('section','empty');box.append(icon(name),el('h2','',title));
    if(text)box.append(el('p','',text));
    if(action)box.append(action);
    return box;
}
// A thumbnail for list rows: the title's poster when the download knows it, else an icon.
function thumb(item,fallback='movie',thumbnail=''){
    const box=el('span','thumb');
    box.setAttribute('aria-hidden','true');
    if(item?.poster?.startsWith('https://'))box.append(img(tmdbImage(item.poster,'w342'),true));
    else if(thumbnail)box.append(img(location.origin+thumbnail,true));
    else box.append(icon(fallback));
    return box;
}
// Offline downloads: a queue of files. The page asks the native queue for a snapshot and redraws rows in place.
const downloadStates={waiting:'Ждёт сеть',running:'Скачивается',pausing:'Останавливаю',paused:'На паузе',deleting:'Удаляется',
    waitingStorage:'Ждёт свободного места',noSpace:'Недостаточно места',error:'Ошибка',restart:'Файл на сервере изменился',ready:'Скачано'};
function downloadLabel(job){
    const pct=job.total && job.phase!=='ready'?' · '+Math.floor(job.bytes*100/job.total)+'%':'';
    const size=job.total?' · '+downloadSize(job.bytes)+(job.phase==='ready'?'':' из '+downloadSize(job.total)):'';
    const state=job.phase==='waiting' && job.unmetered?'Ждёт Wi-Fi':downloadStates[job.phase] || job.phase;
    return state+pct+size;
}
// Set by «Скачать через плеер»; the next player launch asks to save the video offline. Closing the dialog
// without starting playback drops it, so a cancelled download never turns a later viewing into one.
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
    const storage=el('p','storage');
    storage.append(icon('storage'),storageText([ready.length+' '+plural(ready.length,'файл','файла','файлов')+' · ',downloadSize(total)],data.free?[' · свободно ',downloadSize(data.free)]:null));
    const head=el('div','shelf-head');
    if(mode==='tv')head.append(el('h2','shelf-title','Скачанное'));
    head.append(storage);
    const controls=el('div','offline-controls');
    for(const [id,label] of [['new','Сначала новые'],['name','По названию'],['size','По размеру']]){
        const b=btn(label,()=>{offlineSort=id;renderOfflineShelf(shelf,data);focus(shelf.querySelector('[aria-pressed=true]'));},'chip');
        b.setAttribute('aria-pressed',String(offlineSort===id));controls.append(b);
    }
    const list=el('div','list offline-list');
    function draw(){
        const term=searchText(offlineFilter);
        const rows=ready.filter(job=>!term || searchText(job.title).includes(term)).sort((a,b)=>
            offlineSort==='name'?a.title.localeCompare(b.title,'ru'):offlineSort==='size'?(b.total-a.total):(b.created-a.created));
        list.replaceChildren(...rows.map(job=>{
            const row=el('div','offline-file');const status=el('p','row-report');status.setAttribute('role','status');
            const actions=el('div','row-actions');actions.append(ibtn('play','',()=>playDownload(job.id,status),'','Смотреть офлайн'));
            row.append(thumb(job.item,'movie',job.thumbnail),el('p','row-title',job.title),el('p','row-meta',downloadSize(job.total)),actions,status);
            return row;
        }));
        if(!rows.length)list.append(el('p','note section','Ничего не найдено.'));
    }
    const parts=[head,controls];
    if(ready.length>5){
        const filter=el('input','address offline-filter');filter.type='search';filter.placeholder='Найти в скачанном';
        filter.setAttribute('aria-label','Найти в скачанном');filter.value=offlineFilter;remoteInput(filter);
        filter.oninput=()=>{offlineFilter=filter.value;draw();};
        parts.push(filter);
    }
    draw();
    shelf.replaceChildren(...parts,list);
    shelf.hidden=false;
}
// "Скачано 32 МБ · свободно 4,7 ГБ": labels plain, numbers bold, one text run so the flex gap stays between icon and text.
function storageText(...parts){
    const text=el('span');
    for(const part of parts.filter(Boolean)){text.append(document.createTextNode(part[0]),el('strong','',part[1]));}
    return text;
}
function plural(n,one,few,many){
    const t=n%100,u=n%10;
    return t>10 && t<20?many:u===1?one:u>=2 && u<=4?few:many;
}
function showDownloads(){
    const addLink=ibtn('add','',()=>downloadLinkDialog(()=>refresh()),'plain','Скачать по ссылке');
    root.replaceChildren(pageHeader('Загрузки',addLink));
    const storage=el('p','storage');
    const list=el('div','list download-list');
    const hint=el('p','note section','В плеере есть кнопка «Скачать», если сайт отдаёт видео одним MP4-файлом. Прямую ссылку на MP4 можно добавить кнопкой с плюсом вверху.');
    const notifications=ibtn('settings','Уведомления о загрузках',()=>Cinema.downloadNotificationSettings(),'subtle');
    root.append(storage,list,hint,notifications);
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
            const name=el('p','download-title');const status=el('p','row-meta');const progress=el('progress','download-progress');
            const report=el('p','row-report');report.setAttribute('role','status');const buttons=el('div','download-buttons');
            box.append(thumb(job.item,'download',job.thumbnail),name,status,progress,buttons,report);
            r={box,name,status,progress,buttons,report,phase:'',thumbnail:job.thumbnail};rows.set(job.id,r);
        }
        if(r.thumbnail!==job.thumbnail){
            r.box.firstChild.replaceWith(thumb(job.item,'download',job.thumbnail));r.thumbnail=job.thumbnail;
        }
        r.thumbnailPending=job.thumbnailPending;
        r.name.textContent=job.title;
        r.status.textContent=downloadLabel(job);
        r.progress.hidden=!job.total || job.phase==='ready' || job.phase==='deleting';
        if(!r.progress.hidden){r.progress.max=job.total;r.progress.value=Math.min(job.bytes,job.total);}
        if(job.error && job.phase!=='ready' && job.phase!=='noSpace')r.report.textContent=job.error;
        if(r.phase===job.phase)return r.box;
        r.phase=job.phase;
        const keepFocus=r.box.contains(document.activeElement);
        r.buttons.replaceChildren();r.box.querySelector('.confirm-row')?.remove();
        if(!job.error || job.phase==='noSpace')r.report.textContent='';
        if(job.phase==='deleting'){
            r.report.textContent='';
            if(keepFocus)focus(addLink);
            return r.box;
        }
        if(job.phase==='ready')r.buttons.append(ibtn('play','',()=>playDownload(job.id,r.report),'','Смотреть'));
        if(job.phase==='paused'||job.phase==='error'||job.phase==='noSpace')r.buttons.append(ibtn('download','',()=>act(job.id,'resume'),'','Продолжить'));
        if(job.phase==='restart')r.buttons.append(ibtn('retry','',()=>act(job.id,'restart'),'','Скачать заново'));
        if(job.phase==='running'||job.phase==='waiting'||job.phase==='waitingStorage')r.buttons.append(ibtn('pause','',()=>act(job.id,'pause'),'','Пауза'));
        if(job.phase==='waitingStorage'||job.phase==='noSpace')r.buttons.append(ibtn('storage','',()=>Cinema.downloadStorageSettings(),'','Освободить место'));
        const remove=ibtn('delete','',()=>{
            if(r.box.querySelector('.confirm-row'))return;
            const confirmRow=el('div','confirm-row');
            const confirm=btn('Удалить файл',()=>act(job.id,'delete'),'danger');
            confirmRow.append(btn('Отмена',()=>{confirmRow.remove();focus(remove);},'subtle'),confirm);
            r.box.append(confirmRow);focus(confirm);
        },'plain','Удалить');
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
            const used=jobs.filter(j=>j.phase==='ready').reduce((sum,j)=>sum+(j.total || 0),0);
            storage.replaceChildren(icon('storage'),storageText(['Скачано ',downloadSize(used)],[' · свободно ',downloadSize(data.free || 0)]));
            storage.hidden=!jobs.length;
            const ids=new Set(jobs.map(j=>j.id));
            for(const [id,r] of rows)if(!ids.has(id)){r.box.remove();rows.delete(id);}
            list.querySelector('.empty')?.remove();
            jobs.forEach((job,index)=>{
                const box=draw(job);
                if(list.children[index]!==box)list.insertBefore(box,list.children[index] || null);
            });
            if(!jobs.length)list.append(empty('download','Загрузок пока нет','Откройте фильм или серию и нажмите «Скачать»: видео сохранится на устройстве.'));
        }catch(e){storage.hidden=false;storage.textContent=e.message;}
        finally{busy=false;}
    }
    refresh();
    const poll=setInterval(()=>{
        if(!list.isConnected){clearInterval(poll);return;}
        if([...rows.values()].some(r=>r.thumbnailPending || !['ready','paused','error','restart','noSpace'].includes(r.phase)))refresh();
    },1500);
}
function downloadLinkDialog(done){
    beginDialog('download-link','Скачать по ссылке');
    mountDownloadForm(modal,()=>{closeDialog();done();});
    focus(modal.querySelector('input'));
}
function mountDownloadForm(container,done){
    const form=el('form','download-form');
    const input=el('input');input.type='url';input.required=true;input.placeholder='https://…';input.setAttribute('aria-label','Прямая ссылка на MP4');
    const titleInput=el('input');titleInput.type='text';titleInput.maxLength=120;titleInput.placeholder='Как назвать файл';titleInput.setAttribute('aria-label','Название видео');
    remoteInput(input);remoteInput(titleInput);
    const network=el('label','note');const metered=el('input');metered.type='checkbox';
    network.append(metered,document.createTextNode('Можно через мобильную сеть'));
    const urlField=el('label','download-field');urlField.append(el('span','','Прямая ссылка на MP4'),input);
    const titleField=el('label','download-field');titleField.append(el('span','','Название, необязательно'),titleInput);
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
    container.append(form,report);
}
let librarySection='saved';
function showLibrary() {
    root.replaceChildren(pageHeader('Моё',mode!=='tv' && settingsButton()));
    const name=profileName();
    const profile=btn('',profileSheet,'profile-row');
    const text=el('span');text.append(el('strong','',name),el('small','',profileStats()));
    profile.append(el('span','avatar',name.slice(0,1).toUpperCase()),text,icon('chevron'));
    root.append(profile);
    if(mode!=='tv'){
        const controls=el('div','chips library-sections');
        controls.setAttribute('aria-label','Разделы медиатеки');
        for(const [id,label] of [['saved','Избранное'],['offline','Скачанное'],['history','История']]){
            const toggle=btn(label,()=>switchLibrary(id),'chip');
            toggle.setAttribute('aria-pressed',String(librarySection===id));
            controls.append(toggle);
        }
        root.append(controls);slidePill(controls,'library');
    }
    if(mode==='tv' || librarySection==='offline'){
        const offline=el('section','');
        offline.id='offline-shelf';
        offline.hidden=true;
        const nothing=empty('download','Скачанных видео пока нет','Нажмите «Скачать» в карточке фильма или в плеере.');
        const error=el('p','note section','Не удалось проверить скачанные видео.');
        nothing.hidden=mode==='tv';error.hidden=true;
        root.append(offline,nothing,error);
        request('offlineDownload',{}).then(data=>{
            renderOfflineShelf(offline,data);
            nothing.hidden=mode==='tv' || (data.jobs || []).some(job=>job.phase==='ready');
        }).catch(()=>{nothing.hidden=true;error.hidden=mode==='tv';});
    }
    if(mode==='tv' || librarySection==='history'){
        const history=mode==='tv'?viewings.filter(it=>!it.finished):viewings;
        if(history.length)root.append(...(mode==='tv'?[el('h2','titleline','Досмотреть')]:[]),continueGrid(history));
        else if(mode!=='tv')root.append(empty('history','История пока пуста','Здесь появятся фильмы и серии, которые вы открывали.'));
    }
    if(mode==='tv' || librarySection==='saved'){
        if(mode==='tv')root.append(el('h2','titleline','Избранное'));
        if(favorites.length)root.append(grid(favorites));
        else root.append(empty('bookmark','Здесь будут ваши фильмы','Откройте карточку и нажмите «В избранное».'));
    }
    const local=ibtn('folder','Открыть видео с устройства',()=>Cinema.pickLocalVideo(),'subtle section');
    root.append(local);
}
const librarySections=['saved','offline','history'];
function switchLibrary(id){
    if(id===librarySection || !librarySections.includes(id))return;
    slideContent(librarySections.indexOf(id)>librarySections.indexOf(librarySection));
    librarySection=id;showLibrary();focus(root.querySelector('.library-sections [aria-pressed=true]'));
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
// An episode watched through a torrent opens its series card with «Продолжить» first, never the video by itself.
let resumeTorrent=null;
async function openItem(item,page,from,hint=null,similarUrl='') {
    const torrent=page?.match(/#torrent-([a-f0-9]{40})-(\d+)$/i);
    resumeTorrent=null;
    if(torrent){
        const saved=viewings.find(row=>row.page===page);
        resumeTorrent={url:item.url,page,title:saved?.title||item.title,position:saved?.position||0,hash:torrent[1],index:Number(torrent[2])};
        page=item.url;hint=null;
    }
    if(item.kind==='Видео' && item.url.startsWith('content://')){
        Cinema.resumeLocalVideo(item.url,item.title);
        return;
    }
    followFirstResult=false;
    similarFocusUrl=similarUrl;
    if(!currentItem){returnScroll=window.scrollY;titleButton=from;}
    const token=++version;currentItem=item;detail=null;selected=0;activeEpisode='';sectionPage='';episodes=[];seasons=[];
    root.classList.remove('detail-page');
    document.body.classList.add('is-detail');animateEnter();
    root.replaceChildren(backButton(),detailSkeleton());window.scrollTo(0,0);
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
    }catch(e){if(token===version){
        root.replaceChildren(backButton());failure(e,()=>openItem(item,page,from,hint,similarUrl));
    }}
}
function mp4Sources(data){
    return (data.players || []).filter(source=>{
        if(source.type!=='direct')return false;
        try {
            const url=new URL(source.url);
            return url.protocol==='https:' && !url.username && !url.password && !url.hash && /\.mp4$/i.test(url.pathname);
        }catch(_){return false;}
    });
}
// One «Скачать» next to the episode list; the choice of what to save comes after.
function downloadButton(item,episodes,seasons,current){
    const b=ibtn('download','Скачать',()=>downloadPicker(item,episodes,seasons||[],current),'subtle download-pick');
    return b;
}
function downloadPicker(item,episodes,seasons,current){
    beginDialog('download-pick','Что скачать');
    const box=el('div','source-options');modal.append(box);
    const now=episodes.find(part=>part.url===current);
    function toggles(rows,title,run){
        const picked=new Set();
        const status=el('p','note',title);
        const list=el('div','source-options pick-list');
        const go=btn('Скачать',()=>run(rows.filter((_,i)=>picked.has(i))),'primary');go.disabled=true;
        rows.forEach((row,i)=>{
            const b=btn(row.label+(row.name?' · '+row.name:''),()=>{
                picked.has(i)?picked.delete(i):picked.add(i);
                b.setAttribute('aria-pressed',String(picked.has(i)));
                go.disabled=!picked.size;
                go.textContent=picked.size?'Скачать ('+picked.size+')':'Скачать';
            },'option');
            b.setAttribute('aria-pressed','false');list.append(b);
        });
        box.replaceChildren(status,list,go);focus(list.querySelector('button'));
    }
    async function seasonsRun(chosen){
        box.replaceChildren(el('p','note','Собираю серии…'));
        try{
            const all=[];
            for(const season of chosen){const d=await getDetail(season.url);all.push(...d.episodes);}
            if(!box.isConnected)return;
            if(!all.length){box.replaceChildren(el('p','note','В выбранных сезонах нет серий.'));return;}
            downloadSeason(item,all);
        }catch(e){if(box.isConnected)box.replaceChildren(el('p','note',errorPhrase(e)));}
    }
    if(now)box.append(btn('Эта серия · '+now.label,()=>downloadSeason(item,[now]),'option'));
    box.append(btn('Весь сезон · '+episodes.length+' '+plural(episodes.length,'серия','серии','серий'),()=>downloadSeason(item,episodes.slice()),'option'));
    if(episodes.length>1)box.append(btn('Выбрать серии',()=>toggles(episodes,'Отметьте серии.',rows=>downloadSeason(item,rows)),'option'));
    if(seasons.length>1)box.append(btn('Несколько сезонов',()=>toggles(seasons,'Отметьте сезоны.',seasonsRun),'option'));
    focus(box.querySelector('button'));
}
// parts: the episodes (or the one film page) to save; viaPlayer: what to offer when no direct MP4 is found.
async function downloadSeason(item,parts,viaPlayer=null){
    const single=parts.length===1;
    beginDialog('download-season',single?'Скачать':'Скачать сезон');
    const status=el('p','note','Ищу MP4-источники…');status.setAttribute('role','status');modal.append(status);
    const options=el('div','source-options');modal.append(options);
    async function load(){
        try {
            const first=await getDetail(parts[0].url);
            if(!options.isConnected)return;
            const sources=mp4Sources(first).filter((source,i,all)=>all.filter(other=>other.label===source.label).length===1);
            status.textContent=sources.length?(single?'Выберите источник.':'Выберите источник для всех серий.'):
                single?'Прямой ссылки на файл нет.':'У этого сезона нет прямого MP4-источника.';
            for(const source of sources)options.append(btn(source.label,()=>prepare(source),'option'));
            if(!sources.length && viaPlayer){
                status.textContent+=' Можно сохранить видео, запустив просмотр: плеер добавит его в загрузки.';
                options.append(btn('Скачать через плеер',viaPlayer,'secondary'));
            }
            if(mode==='tv' && document.activeElement.classList.contains('modal-dismiss'))focus(options.querySelector('button'));
        }catch(e){
            if(options.isConnected){status.textContent=errorPhrase(e);options.replaceChildren(btn('Повторить',load));}
        }
    }
    async function prepare(source){
        options.replaceChildren();focus(modal.querySelector('.modal-dismiss'));
        const jobs=[], missing=[];
        for(let start=0;start<parts.length;start+=3){
            if(!options.isConnected)return;
            status.textContent='Проверяю серии '+(start+1)+'–'+Math.min(start+3,parts.length)+' из '+parts.length+'…';
            await Promise.all(parts.slice(start,start+3).map(async(part,index)=>{
                try{
                    const data=await getDetail(part.url);
                    const matches=mp4Sources(data).filter(candidate=>candidate.label===source.label);
                    if(matches.length===1){
                        jobs[start+index]={url:matches[0].url,title:[item.title,part.label,part.name].filter(Boolean).join(' · '),item,page:part.url};
                        return;
                    }
                }catch(_){}
                missing[start+index]=part.label;
            }));
        }
        if(!options.isConnected)return;
        if(missing.length){
            status.textContent='Не удалось найти MP4 для всех серий: '+missing.filter(Boolean).join(', ')+'.';
            options.append(btn('Другой источник',load));focus(options.firstChild);return;
        }
        status.textContent=single?jobs[0].title:'В сезоне '+jobs.length+' '+plural(jobs.length,'серия','серии','серий')+'.';
        const size=el('p','note','Примерный объём: определяю…');size.setAttribute('role','status');
        const wifi=settingSwitch('Только по Wi-Fi',true,()=>{});
        const confirm=btn('Скачать',enqueue,'primary');
        confirm.disabled=true;
        options.classList.add('season-confirmation');
        options.append(size,wifi,confirm,btn('Другой источник',()=>{
            options.classList.remove('season-confirmation');
            options.replaceChildren();status.textContent='Ищу MP4-источники…';load();
        },'secondary'));
        focus(wifi.querySelector('input'));

        const sample=[...new Set([0,Math.floor(jobs.length/2),jobs.length-1])];
        const estimates=[];
        let timeout;
        await Promise.race([
            Promise.all(sample.map(i=>request('downloadSize',{url:jobs[i].url})
                .then(data=>estimates.push(Number(data.bytes))).catch(()=>{}))),
            new Promise(resolve=>{timeout=setTimeout(resolve,3000);})
        ]);
        clearTimeout(timeout);
        if(size.isConnected){
            const known=estimates.filter(bytes=>bytes>0 && Number.isFinite(bytes));
            const total=known.length?known.reduce((sum,bytes)=>sum+bytes,0)*jobs.length/known.length:0;
            size.textContent=total?'Примерный объём: '+downloadSize(total):'Примерный объём неизвестен.';
            confirm.disabled=false;
        }
        async function enqueue(){
            if(confirm.disabled)return;
            const allowMetered=!wifi.querySelector('input').checked;
            options.querySelectorAll('button,input').forEach(control=>{control.disabled=true;});
            focus(modal.querySelector('.modal-dismiss'));
            status.textContent='Добавляю серии в очередь…';
            try {
                const result=await request('offlineDownload',{action:'startBatch',items:jobs.map(job=>({...job,allowMetered}))});
                if(!options.isConnected)return;
                status.textContent='Добавлено: '+result.added+' · уже в загрузках: '+result.existing+'.'+(result.error?' '+result.error:'');
                options.replaceChildren(btn('К загрузкам',()=>{closeDialog();openSection('downloads');}));focus(options.firstChild);
            }catch(e){
                if(!options.isConnected)return;
                status.textContent=errorPhrase(e);
                options.querySelectorAll('button,input').forEach(control=>{control.disabled=false;});focus(confirm);
            }
        }
    }
    load();
}
function partList(parts,current,isSeason,choose){
    const list=el('div',isSeason?'part-seasons':'episode-list');
    const history=new Map(), torrentHistory=new Map();
    if(!isSeason)for(const viewing of viewings){
        history.set(viewing.page,viewing);
        if(!viewing.page.includes('#torrent-') || viewing.item?.url!==currentItem?.url)continue;
        const match=viewing.title.match(/ · Сезон (\d+) · серия (\d+)$/i);
        if(match){
            const key=Number(match[1])+':'+Number(match[2]);
            if(!torrentHistory.has(key))torrentHistory.set(key,viewing);
        }
    }
    for(const part of parts){
        const row=btn('',()=>choose(part,isSeason),'option');
        if(isSeason){
            row.setAttribute('aria-pressed',String(part.url===current));
            row.append(el('strong','',part.label));
        }else{
            row.dataset.episode=part.url;
            const seen=history.get(part.url) || torrentHistory.get(Number(part.season)+':'+partNumber(part));
            const name=part.name && part.name!==part.label?part.name:'';
            const watched=seen?.finished?'Досмотрено':seen?.duration>0 && seen.position>0?
                'Просмотрено '+Math.min(100,Math.round(100*seen.position/seen.duration))+'%':'';
            row.setAttribute('aria-label',[part.label,name,watched].filter(Boolean).join(', '));
            if(part.url===current)row.setAttribute('aria-current','true');
            const label=el('strong','',part.label);
            row.append(label);
            if(name)row.append(el('span','',name));
            if(seen?.finished || (seen?.duration>0 && seen.position>0)){
                const progress=el('progress','episode-progress');
                progress.max=seen.duration || 1;progress.value=seen.finished?progress.max:Math.min(progress.max,seen.position);
                progress.setAttribute('aria-hidden','true');
                row.append(progress);
            }
            if(seen?.finished){
                row.classList.add('finished');
                const finished=el('span','episode-finished');finished.append(icon('check'),document.createTextNode('Досмотрено'));
                row.append(finished);
            }
        }
        list.append(row);
    }
    // Episodes without their own names read better as a grid of numbers than as a long list of «Серия N».
    if(isSeason || !parts.some(part=>part.name && part.name!==part.label))list.classList.add('compact');
    return list;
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
    if(seriesContext())playSeries(prefersExternal('video'),true);
    else if(isAnime(currentItem) && activeEpisode===next.url)playAnime(prefersExternal('video'));
}
// The player shows «Предыдущая серия» only when there is an episode before the current one.
function hasPrevEpisode(){
    const index=episodes.findIndex(ep=>ep.url===activeEpisode);
    if(index>0)return true;
    return index===0 && seasons.findIndex(x=>x.url===sectionPage)>0;
}
// Called by the player's «Предыдущая серия»: the episode before, or the last one of the previous season.
async function playPrevEpisode(){
    if(!currentItem || !episodes.length)return;
    const index=episodes.findIndex(ep=>ep.url===activeEpisode);
    let prev=index>0?episodes[index-1]:null;
    if(!prev){
        if(index!==0)return;
        const s=seasons.findIndex(x=>x.url===sectionPage);
        const season=s>0?seasons[s-1]:null;
        if(!season)return;
        await selectPart(season,true,{quiet:true});
        prev=episodes[episodes.length-1];
        if(!prev)return;
    }
    await selectPart(prev,false,{quiet:true});
    if(seriesContext())playSeries(prefersExternal('video'),true);
    else if(isAnime(currentItem) && activeEpisode===prev.url)playAnime(prefersExternal('video'));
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
        // The series' source is a website: an episode plays there, with the remembered player or a choice of players.
        else if(seriesContext() && !options.quiet)playSeries(prefersExternal('video'),true);
        else if(isAnime(currentItem) && !options.quiet)playAnime(prefersExternal('video'));
    }catch(e){if(token===version){
        loading.replaceChildren();failure(e,()=>selectPart(part,isSeason,options),loading);
        if(mode==='tv')focus(loading.querySelector('button'));
    }}
}
function backButton(){return ibtn('back','',back,'back','Назад');}
// «Смотреть» asks how: online through the sites' players, or through a torrent. Both are first-class ways.
// online: what «Онлайн» does on this page (the voice-over list for a series, the player list for a film).
function torrentOnly(){try{return localStorage.getItem('torrentOnly')==='true';}catch(_){return false;}}
function setTorrentOnly(value){try{saveLocal('torrentOnly',String(value));}catch(_){}}
// Back from the torrent steps: the «Как смотреть» choice, or nothing to go back to in torrent-only mode.
function wayBack(){if(torrentOnly())closeDialog();else watchWay();}
function watchWay(online=()=>otherSites(),external=false,again=false,auto=false){
    const item=currentItem;if(!item)return;
    const ctx=seriesContext();
    const hint=ctx?{season:ctx.season,episode:ctx.episode}:
        {season:partNumber(seasons.find(s=>s.url===sectionPage)),episode:partNumber(episodes.find(e=>e.url===activeEpisode))};
    const year=item.year || detail?.year || '';
    const seriesLike=!!ctx || item.kind==='Сериал';
    // A series is watched from one chosen source; on a website episode «другой источник» means another player there.
    if(seriesLike){
        if(ctx && ctx.activeEpisode && effectiveSeriesSource(item)?.type==='site'){online();return;}
        seriesSourceDialog(auto);return;
    }
    if(torrentOnly()){seriesLike?torrentEpisode(item,year,hint,again):torrentDialog(item,year,hint);return;}
    // auto: pressed «Смотреть». The card's quiet lookup found the film only one way: open that way at once.
    const only=auto===true?onlyWay(availabilityFor(item),item):'';
    if(only==='sites'){online();return;}
    if(only==='torrent'){torrentDialog(item,year,hint,prefersExternal('torrent'),{note:'На сайтах фильм не нашёлся, поэтому сразу раздачи.'});return;}
    beginDialog('watch-way','Как смотреть');
    const where=[hint.season?'сезон '+hint.season:'',hint.episode?'серия '+hint.episode:''].filter(Boolean).join(', ');
    modal.append(el('p','note',item.title+(where?' · '+where:'')));
    const infos=[];
    function row(name,title,text,fn){
        const b=btn('',fn,'option way'),info=el('span','',text);b.append(icon(name),el('strong','',title),info);modal.append(b);
        infos.push({info,fallback:text});return b;
    }
    const onlineRow=row('source','Онлайн',hint.episode?'Сайты, где есть эта серия':seriesLike?'Плееры сайтов, выбор озвучки':'Плееры сайтов, выбор источника',online);
    const saved=savedTorrent(item), choice=seriesLike?torrentChoice(item):{};
    // A series asks for the voice-over and quality and picks the release itself; a film lists the releases.
    // «Продолжить» on the card reuses the remembered release; here a series always chooses anew.
    const torrentRow=row('torrent','Через торрент',seriesLike?(choice.voice?'Прошлый выбор: '+torrentChoiceLabel(choice):'Озвучка и качество, раздача подберётся сама'):
        saved?'Раздача «'+saved.title+'» или другая':'Раздачи с трекеров прямо в «Сеансе»',
        ()=>seriesLike?torrentEpisode(item,year,hint,true):torrentDialog(item,year,hint));
    // What the card's quiet lookup found, filled in as the answers come.
    const [onlineText,torrentText]=infos;
    const stop=watchAvailability(item,state=>{
        if(onlineRow.isConnected===false){stop?.();return;}
        // The film's own site is open already: «Онлайн» means its players, the count adds nothing.
        if(tmdbTitle(item.url))onlineText.info.textContent=availabilityText(state,'sites',onlineText.fallback,item);
        torrentText.info.textContent=availabilityText(state,'torrent',torrentText.fallback,item);
    });
    focus(onlyWay(availabilityFor(item),item)==='torrent'?torrentRow:modal.querySelector('.option'));
}
// How «Продолжить» resumes a series episode: the last way it was watched, if that way still has a remembered source.
// One card per film or series: the most recent unfinished episode stands for the whole series.
function latestPerTitle(rows){
    const seen=new Set();
    return rows.filter(row=>{const key=row.item?.url || row.page;if(seen.has(key))return false;seen.add(key);return true;});
}
function continueWay(ctx){
    const item=ctx.item, hint={season:ctx.season,episode:ctx.episode}, year=item.year || ctx.detail?.year || '';
    const online=sourcePreferences(ctx).choice, torrent=savedTorrent(item), last=lastWay(item);
    const viaTorrent=()=>({label:torrentChoice(item).label || 'торрент',play:()=>torrentEpisode(item,year,hint)});
    if(torrentOnly())return torrent && hint.episode?viaTorrent():null;
    const viaSite=()=>({label:online.label,play:()=>playSeries(prefersExternal('video'),true)});
    if(last?.way==='torrent' && torrent && hint.episode)return viaTorrent();
    if(online)return viaSite();
    if(torrent && hint.episode)return viaTorrent();
    return null;
}
// A series card has exactly two actions: the orange play or continue button and, under it, «Выбрать новый источник».
// onlyPlay: no source yet, so «Смотреть» itself is the choice.
function seriesActions(actions,onlyPlay){
    const main=actions.querySelector('.primary') || actions.querySelector('button');
    if(!main)return main;
    const stack=el('div','play-actions stacked series-actions');
    stack.append(main);
    if(!onlyPlay){
        const change=btn('Выбрать новый источник',()=>seriesSourceDialog(),'secondary');
        change.dataset.newSource='';
        stack.append(change);
    }
    actions.replaceChildren(stack);
    return main;
}
function promotePlayAction(actions,button,rank){
    const current=actions.querySelector('.primary');
    if(current && Number(current.dataset.actionRank || 0)>rank){
        button.classList.add('secondary');current.after(button);return current;
    }
    if(current){
        current.classList.remove('primary');current.classList.add('secondary');
    }
    button.dataset.actionRank=String(rank);
    button.classList.add('primary');
    actions.prepend(button);
    return button;
}
function showDetail(moveFocus=false) {
    const item=currentItem,d=detail;
    // A series shows the parts of its chosen source. Parts loaded from another site give way to it, unless an episode is open.
    const isSeries=item.kind==='Сериал', source=isSeries?effectiveSeriesSource(item):null;
    const partsOrigin=d.seriesCatalogBase || (tmdbTitle(item.url)?'':item.url);
    const sourceParts=source?.type==='site' && source.url===partsOrigin;
    if(isSeries && !sourceParts && (source || !activeEpisode)){
        seasons=[];episodes=[];sectionPage='';activeEpisode='';
    }
    document.body.classList.add('is-detail');
    if(moveFocus)animateEnter();
    root.replaceChildren(backButton());
    // Title page: the backdrop behind everything, poster beside the facts (TV and tablets), actions under them.
    const bg=el('div','title-bg');bg.append(img(d.backdrop?tmdbImage(d.backdrop,'w1280'):tmdbImage(item.poster,'w342')));root.append(bg);
    root.classList.add('detail-page');
    const banner=el('div','title-head'),poster=el('div','title-poster'),h=el('div','title-info');
    poster.append(img(item.poster));
    if(item.kind==='Сериал' || seasons.length)poster.append(el('span','tag-tv','TV'));
    h.append(el('div','eyeline',meta(item)),el('h1','',item.title));
    // Facts in equal columns: a value on top, what it is below.
    const facts=el('div','facts');
    const fact=(value,label,cls='')=>{const cell=el('span','fact'+(cls?' '+cls:''));const top=el('b');top.append(...[].concat(value));cell.append(top,el('small','',label));facts.append(cell);};
    if(item.score)fact([icon('star'),document.createTextNode(item.score)],'рейтинг','rating');
    if(seasons.length)fact(String(seasons.length),plural(seasons.length,'сезон','сезона','сезонов'));
    else if(episodes.length)fact(String(episodes.length),plural(episodes.length,'серия','серии','серий'));
    if(item.year)fact(String(item.year),(item.kind || 'год').toLowerCase());
    if(facts.childElementCount)h.append(facts);
    if(d.genres){
        const genres=el('div','genres');genres.setAttribute('aria-label','Жанры');
        for(const name of String(d.genres).split(/\s*[,·\/]\s*/).filter(Boolean).slice(0,6))genres.append(el('span','genre',name));
        h.append(genres);
    }
    banner.append(poster,h);root.append(banner);
    const body=el('div','detailbody');root.append(body);
    const place=mode==='tv'?h:body;
    const actions=el('div','actions'),bar=el('div','action-bar');place.append(actions,bar);
    const hasEpisodeList=seasons.length>0 || episodes.length>0;
    const selectable=!hasEpisodeList || !!activeEpisode;
    let primary;
    const series=seriesContext();
    const movie=item.kind!=='Сериал' && !hasEpisodeList;
    const anime=isAnime(item);
    const tmdb=tmdbTitle(item.url);
    // Secondary actions, collected first and laid out in one fixed order below.
    let siteButton=null,qualityButton=null,saveButton=null,dropButton=null;
    // The series' parts come from a source that loads below (a torrent, another site) or from none yet.
    const partsLater=isSeries && !hasEpisodeList && !sourceParts;
    if(partsLater){
        primary=ibtn('play','Смотреть',()=>seriesSourceDialog(true),'primary');
        actions.append(primary);
    }else if(movie || tmdb && !hasEpisodeList){
        actions.append(playActions('Смотреть',false,()=>watchWay(undefined,false,false,true)));
        primary=actions.querySelector('.primary');
    }else if(selectable && (d.players.length || series)) {
        const past=viewings.find(x=>x.page===d.page && x.position && !x.finished);
        const website=!series && !torrentOnly() && !!d.players[selected] && isWebsite(d.players[selected]);
        const label=website?'Открыть плеер сайта':past?'Продолжить с '+clock(past.position):'Смотреть';
        const way=series && continueWay(series);
        if(way){
            // A remembered source: «Продолжить» plays it at once, another source is one row below.
            const stack=el('div','play-actions stacked');
            const go=ibtn('play',(past?'Продолжить с '+clock(past.position):'Продолжить')+' · '+way.label,()=>way.play(),'primary');
            stack.append(go,btn('Другая озвучка или плеер',()=>play(false),'secondary'));
            actions.append(stack);primary=go;
        }else{
            actions.append(playActions(label,!website,external=>website || anime?play(external):watchWay(()=>play(external),external,false,true),!website && prefersExternal('video')));primary=actions.querySelector('.primary');
        }
        if(!series && d.players[selected] && editionNote(d.players[selected]))body.append(el('p','edition-note',editionNote(d.players[selected])+' · RUTUBE'));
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
        primary=ibtn('play',verb+' · '+next.label,()=>selectPart(next,false),'primary');
        actions.append(primary);
    }
    if(!movie && (!tmdb || hasEpisodeList)){
        if(d.website)siteButton=barBtn('external','Сайт Zona',()=>Cinema.play(JSON.stringify(item),JSON.stringify({page:d.page,title:d.title,players:[{label:'Zona',type:'site',url:d.website}]}),0,false));
    }
    if(series && !Cinema.maximumQuality()){
        const season=qualitySeason(series), saved=Cinema.savedQuality(season);
        if(saved>=-1){
            const label=saved===-1?'максимальное':saved===0?'по умолчанию':saved+'p';
            qualityButton=barBtn('quality','Качество',()=>{
                beginDialog('season-quality','Качество для сезона');
                modal.append(el('p','','Сохранено: '+label));
                const reset=btn('Снова спрашивать перед просмотром',()=>{
                    Cinema.forgetQuality(season);closeDialog();showDetail(true);
                },'option');
                modal.append(reset);focus(reset);
            },label);
        }
    }
    // Download for later: the episode or film by its direct MP4 link; the player's own saving stays a fallback.
    const downloadParts=activeEpisode?episodes.filter(ep=>ep.url===activeEpisode):movie && !tmdb?[{url:d.page,label:'',name:''}]:
        !activeEpisode && episodes.length?episodes.slice():[];
    if((primary || movie || series || episodes.length) && source?.type!=='torrent' && !anime)saveButton=barBtn('download','Скачать',()=>{
        const viaPlayer=()=>{
            saveNext=true;
            if(movie || tmdb && !hasEpisodeList)watchWay();else if(series)watchWay(()=>playSeries(false));else watchWay(()=>play(false));
        };
        if(downloadParts.length)downloadSeason(item,downloadParts,viaPlayer);else viaPlayer();
    },downloadParts.length>1?'сезон':'');
    // Already downloaded: the local copy becomes the main action.
    request('offlineDownload',{}).then(data=>{
        const job=(data.jobs || []).find(j=>j.phase==='ready' && (j.page===d.page || j.item && j.item.url===item.url && !hasEpisodeList));
        if(!job || !actions.isConnected)return;
        const previous=actions.querySelector('.primary');
        const button=ibtn('play','Смотреть скачанное',()=>playDownload(job.id),'downloaded');
        const main=promotePlayAction(actions,button,1);
        if(isSeries)seriesActions(actions,partsLater && !source);
        if(mode==='tv' && previous===document.activeElement && main!==previous)focus(main);
    }).catch(()=>{});
    // One toggle: put the title into «Досмотреть», or take it out again.
    const resume=viewings.find(x=>!x.finished && (x.page===d.page || (x.item && x.item.url===item.url)));
    dropButton=barBtn(resume?'close':'history',resume?'Убрать из «Досмотреть»':'Досмотреть',()=>{
        if(resume){Cinema.forgetViewing(resume.page);viewings=viewings.filter(x=>x!==resume);}
        else{
            Cinema.keepViewing(JSON.stringify(item),d.page || item.url,activeEpisode?d.title:item.title);
            viewings=readJson(Cinema.history(),'[]');
        }
        showDetail();focus(root.querySelector('[data-viewing]'));
    });
    dropButton.dataset.viewing='';dropButton.setAttribute('aria-pressed',String(!!resume));
    const favorite=favorites.some(x=>x.url===item.url);
    const star=barBtn(favorite?'bookmarked':'bookmark',favorite?'В избранном':'В избранное',()=>{
        favorites=favorite?favorites.filter(x=>x.url!==item.url):[item,...favorites];
        saveFavorites();showDetail();const again=root.querySelector('[data-star]');again?.classList.add('popped');focus(again);
    });star.dataset.star='';star.setAttribute('aria-pressed',String(favorite));
    bar.append(...[star,saveButton,qualityButton,siteButton,dropButton].filter(Boolean));
    // Back from «Досмотреть» on a torrent episode: continue it from the card.
    if(source?.type!=='torrent' && resumeTorrent && resumeTorrent.url===item.url && viewings.some(row=>row.page===resumeTorrent.page && !row.finished)){
        const r=resumeTorrent;
        const part=r.title.startsWith(item.title+' · ')?r.title.slice(item.title.length+3):'';
        const resume=ibtn('play',(r.position?'Продолжить с '+clock(r.position):'Продолжить')+(part?' · '+part:''),
            ()=>playLocalTorrent(item,r.page,r.title,r.hash,r.index),'');
        primary=promotePlayAction(actions,resume,2);
    }
    if(isSeries)primary=seriesActions(actions,partsLater && !source);
    if(seasons.length) {
        body.append(el('h3','section','Сезоны'),partList(seasons,sectionPage,true,selectPart));
    }
    if(episodes.length){
        const heading=el('div','shelf-head section episodes-head');
        heading.append(el('h3','','Серии'));
        if(!anime)heading.append(downloadButton(item,episodes.slice(),seasons,activeEpisode));
        body.append(heading,partList(episodes,activeEpisode,false,selectPart));
    }
    if(partsLater){
        if(source?.type==='torrent')appendTorrentParts(item,source,body,primary);
        else if(source?.type==='site')appendSiteParts(item,source.url,body,primary);
        else body.append(el('p','section note series-source-hint','Нажмите «Смотреть» и выберите сайт или торрент-раздачу — здесь появятся серии из выбранного источника.'));
    }
    if(isSeries || hasEpisodeList)appendSchedule(item,body);
    prefetchSources(item);
    if(anime){const line=animeNote(d);if(line)episodes.length?body.querySelector('.episodes-head')?.before(line):body.append(line);}
    if(activeEpisode && d.title && d.title!==item.title)body.append(el('p','section',d.title));
    if(!movie && !series && d.players.length>1 && selectable){
        const source=ibtn('source','Плеер · '+d.players[selected].label,()=>sourceDialog(),'secondary section');body.append(source);
    }
    const about=el('section','section'), synopsis=el('p','synopsis',d.description || '');
    const aboutTitle=el('h3','',anime?'Об аниме':seasons.length || item.kind==='Сериал'?'О сериале':'О фильме');
    aboutTitle.hidden=synopsis.hidden=!d.description;
    about.hidden=!d.description;
    about.append(aboutTitle,synopsis);
    updateSynopsis(synopsis,d.description);
    if(d.trailer){about.hidden=false;about.append(ibtn('trailer','Трейлер',()=>Cinema.openTrailer(d.trailer),'secondary section'));}
    body.append(about);
    if(d.cast?.length)appendCast(about,d.cast);
    if(!tmdb && !anime)appendTmdbExtras(item,body,about);
    enrichDetail(item,d,poster,about,synopsis);
    if(moveFocus && mode==='tv')focus(primary || body.querySelector('[data-episode]') || star);
    if(d.similar?.length)appendSimilar(body,d.similar);
    function play(external){if(series){playSeries(external);return;}if(anime){playAnime(external);return;}Cinema.play(JSON.stringify(item),JSON.stringify({page:d.page,title:activeEpisode ? d.title : item.title,players:d.players,saveOffline:consumeSave() && !external}),selected,external);}
}
// Air dates of the newest season: what is out, what comes next and when.
function scheduleSummary(data,today){
    const rows=(data.episodes || []).filter(row=>row.season>0 && row.episode>0 && /^\d{4}-\d{2}-\d{2}$/.test(row.airdate));
    if(!rows.length)return null;
    const next=rows.find(row=>row.airdate>=today) || null;
    const season=next?next.season:Math.max(...rows.map(row=>row.season));
    return {next,season,ended:/ended/i.test(data.status || ''),
        episodes:rows.filter(row=>row.season===season).map(row=>({...row,aired:row.airdate<today}))};
}
const schedules=new Map();
// When the schedule service does not answer, cards stop asking it for a while instead of waiting on it every time.
let scheduleRestUntil=0;
function scheduleFor(item,year=item.year || detail?.year || ''){
    const key=item.url;
    if(!schedules.has(key)){
        if(Date.now()<scheduleRestUntil)return Promise.reject(Object.assign(new Error('rest'),{code:'unavailable'}));
        if(schedules.size>=30)schedules.delete(schedules.keys().next().value);
        const lookup=englishTitle(item,year).then(english=>request('schedule',{title:item.title,english,year}));
        lookup.catch(error=>{
            if(schedules.get(key)===lookup)schedules.delete(key);
            if(error?.code==='unavailable')scheduleRestUntil=Date.now()+15*60000;
        });
        schedules.set(key,lookup);
    }
    return schedules.get(key);
}
function appendSchedule(item,body){
    const lookup=scheduleFor(item);
    const fallback=detail?.episodeSchedule;
    function empty(message){
        section.replaceChildren(el('summary','schedule-summary','График выхода'),el('p','note',message));
        section.hidden=false;
    }
    const section=el('details','section schedule');section.hidden=true;
    body.append(section);
    lookup.catch(error=>{if(fallback?.episodes?.length)return fallback;throw error;}).then(data=>{
        if(!section.isConnected)return;
        const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
        const summary=scheduleSummary(data,today) || (fallback && scheduleSummary(fallback,today));
        if(!summary){empty('Даты выхода серий пока неизвестны.');return;}
        const date=(value,long=false)=>new Date(value+'T12:00:00').toLocaleDateString('ru',long?{day:'numeric',month:'long',weekday:'long'}:{day:'numeric',month:'short'});
        const day=value=>new Date(value+'T12:00:00');
        const short=value=>day(value).toLocaleDateString('ru',{weekday:'short',day:'numeric',month:'short'});
        // Folded by default: the heading says when the next episode comes, the dates open on tap.
        const head=el('summary','schedule-summary');
        head.append(el('h3','','График выхода · сезон '+summary.season));
        section.append(head);
        // The usual weekday of the season, when most episodes share one.
        const counts=[0,0,0,0,0,0,0];for(const row of summary.episodes)counts[day(row.airdate).getDay()]++;
        const usual=counts.indexOf(Math.max(...counts));
        const weekly=summary.episodes.length>=3 && counts[usual]>=summary.episodes.length*0.6;
        const weekdays=['по воскресеньям','по понедельникам','по вторникам','по средам','по четвергам','по пятницам','по субботам'];
        // The next episode in its own block: number, date and how soon.
        const next=el('div','schedule-next');
        if(summary.next){
            const days=Math.round((day(summary.next.airdate)-day(today))/86400000);
            const soon=days===0?'сегодня':days===1?'завтра':'через '+days+' '+plural(days,'день','дня','дней');
            next.append(el('strong','','Серия '+summary.next.episode+' · '+soon),el('span','',date(summary.next.airdate,true)));
            head.append(el('span','note','Серия '+summary.next.episode+' '+soon));
        }else next.append(el('strong','',summary.ended?'Сериал завершён':'Дата следующей серии не объявлена'));
        const last=[...summary.episodes].reverse().find(row=>row.aired);
        if(last && (day(today)-day(last.airdate))/86400000<=7){
            const fresh=el('span','schedule-fresh');fresh.append(el('b','','Новая'),document.createTextNode(' серия '+last.episode+' вышла '+short(last.airdate)));
            next.append(fresh);
        }
        if(weekly && !summary.ended)next.append(el('small','','Новые серии '+weekdays[usual]));
        section.append(next);
        const list=el('ol','schedule-list');
        for(const row of summary.episodes){
            const li=el('li',row.aired?'aired':row===summary.next?'next':'');
            if(mode==='tv')li.tabIndex=0;
            li.append(el('strong','','Серия '+row.episode),el('span','',short(row.airdate)));
            li.setAttribute('aria-label','Серия '+row.episode+', '+date(row.airdate,true)+(row.aired?', вышла':''));
            list.append(li);
        }
        section.append(list);section.hidden=false;
    }).catch(()=>{
        if(!section.isConnected)return;
        empty('Не удалось загрузить даты выхода.');
        section.append(btn('Повторить',()=>{scheduleRestUntil=0;section.remove();appendSchedule(item,body);},'secondary'));
    });
}
const actorRequests=new Map();
function actorFilms(name){
    beginDialog('actor-films',name);
    const status=el('p','note','Ищу фильмы и сериалы с актёром…'),list=el('div','source-options');
    status.setAttribute('role','status');modal.append(status,list);
    if(!actorRequests.has(name)){
        if(actorRequests.size>=20)actorRequests.delete(actorRequests.keys().next().value);
        const lookup=request('actorFilms',{name});
        lookup.catch(()=>{if(actorRequests.get(name)===lookup)actorRequests.delete(name);});
        actorRequests.set(name,lookup);
    }
    actorRequests.get(name).then(data=>{
        if(!list.isConnected)return;
        const seen=new Set();
        const items=data.items.filter(row=>!seen.has(row.title+'|'+row.year) && seen.add(row.title+'|'+row.year));
        status.textContent=items.length?'Выберите, что найти в каталогах.':'Фильмов с этим актёром пока не нашлось.';
        for(const row of items.slice(0,60)){
            const b=btn('',()=>{closeDialog();voiceResult(row.title);},'option');
            b.append(el('strong','',row.title),el('span','',[row.year,row.kind].filter(Boolean).join(' · ')));
            list.append(b);
        }
        focus(list.querySelector('button') || modal.querySelector('.modal-dismiss'));
    }).catch(e=>{
        if(!list.isConnected)return;
        status.textContent=errorPhrase(e);
        list.append(btn('Повторить',()=>actorFilms(name),'secondary'));focus(list.querySelector('button'));
    });
}
// The cast has its own section under the description: «Актёры», a row of photos with the roles.
function castSection(about){
    const section=about.parentElement?.querySelector(':scope>.cast-section');
    if(section)return section;
    const created=el('section','section cast-section');created.hidden=true;
    about.after(created);
    return created;
}
function appendCast(about,people){
    const cast=el('ul','cast-list');
    for(const raw of people){
        const person=typeof raw==='string'?{name:raw}:raw;
        if(!person?.name)continue;
        const row=el('li'),photo=el('span','cast-photo',person.name.slice(0,1));
        if(mode==='tv')row.tabIndex=0;
        // A tap on an actor lists their films; picking one searches the catalogues for it.
        row.setAttribute('role','button');row.onclick=()=>actorFilms(person.name);
        row.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();actorFilms(person.name);}};
        photo.setAttribute('aria-hidden','true');
        if(person.photo)photo.append(img(person.photo,true));
        row.append(photo,el('strong','',person.name));
        if(person.role)row.append(el('small','',person.role));
        cast.append(row);
    }
    if(!cast.children.length)return;
    const section=castSection(about);
    const previous=section.querySelector('.cast-list');
    const active=document.activeElement;
    const focusedIndex=previous?[...previous.children].indexOf(active):-1;
    section.replaceChildren(el('h3','','Актёры'),cast);
    section.hidden=false;
    if(focusedIndex>=0)focus([...cast.children].find(row=>row.textContent===active.textContent) || cast.children[0]);
}
function appendSimilar(body,items){
    if(body.querySelector('.similar'))return;
    const entries=items.map(item=>({item,meta:meta(item),open:button=>{
        relatedHistory.push({item:currentItem,page:resumeTorrent?.page || activeEpisode || sectionPage || detail.page,url:item.url});
        openItem(item,item.url,button);
    }}));
    const row=shelfGrid(entries), block=shelf('Похожие',row);
    block.classList.add('similar');body.append(block);
    if(!similarFocusUrl)return;
    const url=similarFocusUrl;
    similarFocusUrl='';
    Promise.resolve(row.ready).then(()=>{
        if(body.isConnected && !dialog && !menuOpen)
            focus([...row.querySelectorAll('.card')].find(card=>card.dataset.url===url));
    });
}
const tmdbExtras=new Map();
function appendTmdbExtras(item,body,about){
    if(!tmdbAvailable() || !item.year || !item.title)return;
    const key=searchKey(item);
    if(!tmdbExtras.has(key)){
        if(tmdbExtras.size>=40)tmdbExtras.delete(tmdbExtras.keys().next().value);
        const lookup=request('tmdbSearch',{query:item.title}).then(data=>{
            const found=data.items.filter(entry=>entry.kind===item.kind && String(entry.year)===String(item.year) &&
                (searchText(entry.title)===searchText(item.title) || searchText(entry.originalTitle || '')===searchText(item.title)));
            // Several namesakes of the same year: the catalogue lists the best match first.
            const match=found.length>0 && tmdbTitle(found[0].url);
            return match?request('tmdbTitle',{type:match[1],id:match[2]}):null;
        });
        tmdbExtras.set(key,lookup);
        lookup.catch(()=>{if(tmdbExtras.get(key)===lookup)tmdbExtras.delete(key);});
    }
    tmdbExtras.get(key).then(data=>{
        if(!body.isConnected || !data)return;
        if(data.cast?.length)appendCast(about,data.cast);
        if(data.similar?.length)appendSimilar(body,data.similar);
    }).catch(()=>{});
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
        // Actors with the characters they play; a names-only list from the site gives way to this one.
        const seen=new Set(), cast=[];
        for(const person of data.persons || []){
            const name=person.name || person.enName;
            if(!(person.enProfession==='actor' || person.profession==='актеры') || !name || seen.has(name))continue;
            seen.add(name);
            cast.push({name,role:typeof person.description==='string'?person.description:'',
                photo:typeof person.photo==='string' && person.photo.startsWith('https://')?person.photo:''});
            if(cast.length===12)break;
        }
        const current=about.parentElement?.querySelector(':scope>.cast-section:not([hidden])');
        if(cast.length && (!current || !current.querySelector('small')))appendCast(about,cast);
        const trailers=(data.videos?.trailers || []).filter(video=>typeof video.url==='string' &&
            /^https:\/\/(?:rutube\.ru|www\.rutube\.ru|vk\.com|vkvideo\.ru|www\.youtube\.com|youtube\.com|youtu\.be)\//.test(video.url));
        const trailer=trailers.find(video=>/^https:\/\/(?:rutube\.ru|www\.rutube\.ru|vk\.com|vkvideo\.ru)\//.test(video.url)) || trailers[0];
        if(trailer){about.hidden=false;about.append(ibtn('trailer','Трейлер',()=>Cinema.openTrailer(trailer.url),'secondary section'));}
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
    beginDialog('sources','Источник видео');
    detail.players.forEach((p,i)=>{
        const b=btn('',()=>{selected=i;closeDialog();showDetail(true);},'option');
        b.append(el('strong','',p.label));if(editionNote(p))b.append(el('span','edition-note',editionNote(p)));
        b.setAttribute('aria-pressed',String(i===selected));modal.append(b);
    });
    focus(modal.querySelector('[aria-pressed=true]') || modal.querySelector('.option'));
}
function beginDialog(kind,title){
    if(!dialog)priorFocus=document.activeElement;
    closeMenu(false);
    if(!modal.contains(document.activeElement))document.activeElement?.blur();
    dialog=kind;veil.dataset.kind=kind;veil.hidden=false;
    for(const n of [$('chrome'),root]){
        n.setAttribute('inert','');
        n.setAttribute('aria-hidden','true');
    }
    document.body.style.overflow='hidden';modal.replaceChildren();modal.scrollTop=0;
    const h=el('h2','',title);h.id='modalTitle';
    if(kind!=='first'){
        const heading=el('div','modal-heading');
        const dismiss=ibtn('close','',dismissDialog,'modal-dismiss','Закрыть');
        heading.append(h,dismiss);modal.append(heading);
    }else modal.append(h);
    // Explicit focus requested by a dialog takes precedence over this fallback.
    afterFrame().then(()=>{
        if(!dialog || !h.isConnected || modal.contains(document.activeElement))return;
        if(mode==='tv'){
            const options=focusable(modal);
            const target=options.find(n=>!n.classList.contains('modal-dismiss')) || options[0];
            if(target){target.focus({preventScroll:true});reveal(target);return;}
        }
        modal.focus({preventScroll:true});
    });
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
    if(!dialog || dialog==='first')return;
    dialogLeaves(veil);
    dialog='';saveNext=false;delete veil.dataset.kind;veil.hidden=true;modal.replaceChildren();document.body.style.overflow='';
    for(const n of [$('chrome'),root]){
        n.removeAttribute('inert');
        n.removeAttribute('aria-hidden');
    }
    focus(priorFocus?.isConnected && !priorFocus.closest('#sidemenu') && priorFocus!==document.body?priorFocus:entry());priorFocus=null;
    if(highlightsPending)queueMicrotask(showUpdateHighlights);
}
// TV screens usually report 960×540 CSS pixels, half of their real resolution, and the TV layout was
// far too large there. TV mode lays the page out wider and scales it down to the screen; the width is
// the «Размер интерфейса» setting.
const tvSizes=[[1280,'Крупный'],[1600,'Средний'],[1920,'Компактный']], deviceWidth=screen.width;
function tvLayoutWidth(){
    let value=0;try{value=Number(localStorage.getItem('tvWidth'));}catch(_){}
    return tvSizes.some(([width])=>width===value)?value:1600;
}
function tvSizeLabel(){return tvSizes.find(([width])=>width===tvLayoutWidth())[1];}
function applyViewport(tv){
    const meta=document.querySelector('meta[name=viewport]');if(!meta)return;
    const width=tvLayoutWidth(), scale=Math.round(deviceWidth/width*1000)/1000;
    meta.content=tv && scale<1?'width='+width+',initial-scale='+scale+',minimum-scale='+scale+',maximum-scale='+scale+',user-scalable=no':
        // The phone stays at scale 1: without a minimum the WebView zooms the whole page out for a moment
        // when something sticks out sideways while a screen is redrawn (leaving a title card did that).
        'width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1';
}
function tvSizeDialog(){
    beginDialog('tv-size','Размер интерфейса');
    modal.append(el('p','note','Чем компактнее, тем больше помещается на экране без прокрутки.'));
    for(const [width,label] of tvSizes){
        const row=btn(label,()=>{
            try{saveLocal('tvWidth',String(width));}catch(_){}
            applyViewport(mode==='tv');closeDialog();settings();
            focus([...root.querySelectorAll('.settings-row')].find(button=>button.firstChild.textContent==='Размер интерфейса'));
        },'option');
        row.setAttribute('aria-pressed',String(width===tvLayoutWidth()));modal.append(row);
    }
    focus(modal.querySelector('[aria-pressed=true]'));
}
function applyMode(value) {
    mode=value;saveLocal('mode',value);document.body.classList.toggle('tv',value==='tv');Cinema.layout(value==='tv');
    applyViewport(value==='tv');applyTiles();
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
    function choose(change){saveLocal('tiles',JSON.stringify({...tileSettings(),...change}));applyTiles();}
    modal.append(el('h3','section','Сколько в ряду'));
    const counts=el('div','segment-options');
    counts.setAttribute('role','group');counts.setAttribute('aria-label','Сколько в ряду');
    const options=mode==='tv'?[0,4,5,6,7,8,9]:[0,2,3,4,5];
    for(const n of options){
        const b=btn(n?String(n):'Авто',()=>{choose({cols:n});tilesDialog('c'+n);},'option');
        b.dataset.key='c'+n;b.setAttribute('aria-pressed',String(t.cols===n));counts.append(b);
    }
    modal.append(counts,el('h3','section','Размер'));
    const sizes=el('div','segment-options');
    sizes.setAttribute('role','group');sizes.setAttribute('aria-label','Размер плиток');
    for(const s of ['s','m','l']){
        const b=btn(tileSizes[s],()=>{choose({size:s});tilesDialog('s'+s);},'option');
        b.dataset.key='s'+s;b.setAttribute('aria-pressed',String(t.size===s));sizes.append(b);
    }
    modal.append(sizes,btn('Готово',settings,'primary section'));
    focus(modal.querySelector('[data-key="'+(focusKey || 'c'+t.cols)+'"]'));
    if(tab==='home' && !currentItem)showHome();else if(tab==='library' && !currentItem)showLibrary();
}
function modePicker(first) {
    beginDialog(first?'first':'mode',first?'Добро пожаловать в «Сеанс»':'Как будете смотреть?');
    if(first){
        modal.append(el('p','note welcome-note','Фильмы и сериалы с сайтов и торрентов в одном месте. На чём будете смотреть?'));
    }
    for(const [id,kind,label,description] of [
        ['tv','source','Телевизор','Управление пультом'],['mobile','phone','Телефон','Сенсорное управление']
    ]){
        const choice=btn('',()=>choose(id),'option way');
        choice.dataset.mode=id;
        if(mode)choice.setAttribute('aria-pressed',String(mode===id));
        choice.append(icon(kind),el('strong','',label),el('span','',description));modal.append(choice);
    }
    // First launch also asks whether to skip the sites and always open torrent releases.
    const only=first?settingSwitch('Смотреть только через торрент-раздачи',torrentOnly(),()=>{}):null;
    if(only){only.classList.add('welcome-switch');modal.append(only,el('p','note','Всё это можно поменять в настройках.'));}
    const preferred=mode==='tv'||(!mode && Cinema.isTelevision())?'tv':'mobile';
    focus(modal.querySelector('[data-mode="'+preferred+'"]'));
    function choose(v){
        applyMode(v);dialog='mode';closeDialog();
        if(first){
            setTorrentOnly(!!only?.querySelector('input').checked);
            navigate('home');if(v==='tv')focus(entry());openLaunch();
        }
        else{drawChrome();settings();}
    }
}
function back() {
    if(menuOpen){closeMenu();return true;}
    if(dialog==='first')return false;
    if(dialog==='torrent-list'){wayBack();return true;}
    if(dialog==='manage-sites'){finishSiteSettings();return true;}
    if(dialog==='download-cleanup-custom'){downloadCleanupSettings();return true;}
    if(dialog==='tiles' && tab==='settings'){settings();return true;}
    if(dialog){closeDialog();return true;}
    // Going back only fades the previous screen in: it is already familiar.
    enterBack=true;queueMicrotask(()=>{enterBack=false;});
    if(tab==='settings'){
        const previous=settingsReturn || {tab:'home',category:'Все'};
        settingsReturn=null;category=previous.category;navigate(previous.tab);
        if(mode==='tv')focus(entry());
        return true;
    }
    if(currentItem){
        const parent=relatedHistory.pop();
        if(parent){openItem(parent.item,parent.page,null,null,parent.url);return true;}
        const url=currentItem.url,scroll=returnScroll,focusId=titleButton?.dataset.focusId,suggestion=titleButton?.dataset.suggestion;
        const pendingPage=navigate(tab),token=version;
        Promise.resolve(pendingPage).then(async()=>{
            if(token!==version)return;
            await Promise.all([...root.querySelectorAll('.grid.row')].map(grid=>grid.ready));
            requestAnimationFrame(()=>{
                if(token!==version || dialog || menuOpen)return;
                window.scrollTo(0,scroll);
                const cards=[...root.querySelectorAll('.card')];
                const suggestionButton=suggestion && [...root.querySelectorAll('[data-suggestion]')].find(node=>node.dataset.suggestion===suggestion);
                focus(suggestionButton || cards.find(node=>focusId && node.dataset.focusId===focusId) ||
                    cards.find(node=>node.dataset.url===url) || (suggestion && $('title-query')) || entry());
            });
        });
        return true;
    }
    if(tab!=='home'){navigate('home');focus(entry());return true;}
    if(category!=='Все'){selectCategory('Все');return true;}
    return false;
}
function moveFocus(key){
    if(menuOpen && key==='ArrowRight'){closeMenu();return true;}
    const current=document.activeElement;
    const vertical=key==='ArrowDown'||key==='ArrowUp';
    const card=current.closest('.card');
    if(mode==='tv' && !dialog && !menuOpen && !vertical && card){
        const left=key==='ArrowLeft';
        const adjacent=left?card.previousElementSibling:card.nextElementSibling;
        if(adjacent?.matches('.card') && (card.parentElement.classList.contains('row') || adjacent.offsetTop===card.offsetTop)){
            adjacent.focus({preventScroll:true});reveal(adjacent);return true;
        }
        if(left){openMenu();return true;}
    }
    const scope=dialog?modal:menuOpen?$('sidemenu'):document;
    const nodes=focusable(scope,false);
    if(!nodes.includes(current)){
        const first=nodes.find(n=>n.getClientRects().length);
        if(first){first.focus({preventScroll:true});reveal(first);}
        return true;
    }
    const r=current.getBoundingClientRect(),sign=(key==='ArrowRight'||key==='ArrowDown')?1:-1;
    const pos=(b,axis)=>axis?(b.top+b.bottom)/2:(b.left+b.right)/2;
    const origin=pos(r,vertical), lateral=pos(r,!vertical);
    let target=null,best=Infinity,targetAligned=false;
    for(const node of nodes){
        if(node===current)continue;
        const b=node.getBoundingClientRect();
        if(!b.width || !b.height)continue;
        const dist=sign*(pos(b,vertical)-origin);
        if(dist<=3)continue;
        const side=Math.abs(pos(b,!vertical)-lateral);
        const overlap=vertical?(b.right>r.left && b.left<r.right):(b.bottom>r.top && b.top<r.bottom);
        const score=dist+side*(overlap?0.45:4)+(overlap?0:100);
        if(score<best){best=score;target=node;targetAligned=overlap;}
    }
    // Sideways to the left with nothing in this row (settings rows, wide buttons): that is the way to the menu.
    if(target && key==='ArrowLeft' && !targetAligned && mode==='tv' && !dialog){target=null;}
    if(target){target.focus({preventScroll:true});reveal(target);}
    else if(vertical && !dialog && !menuOpen)window.scrollBy({top:sign*Math.round(window.innerHeight*0.45),behavior:'smooth'});
    else if(key==='ArrowLeft' && !dialog)openMenu();
    return true;
}
document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();back();return;}
    if(dialog && e.key==='Tab'){
        const nodes=focusable(modal).filter(n=>n.tabIndex>=0);
        const index=nodes.indexOf(document.activeElement);
        if(index===-1 || (e.shiftKey?index===0:index===nodes.length-1)){
            e.preventDefault();
            focus(e.shiftKey?nodes[nodes.length-1]:nodes[0]);
        }
        return;
    }
    if(!e.key.startsWith('Arrow') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)return;
    followFirstResult=false;
    if((e.target.tagName==='INPUT' || e.target.tagName==='TEXTAREA') && !e.target.readOnly && e.target.type!=='checkbox' && ['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();moveFocus(e.key);
});
let highlightsPending=true;
function showUpdateHighlights(){
    if(!highlightsPending || dialog || document.hidden)return;
    highlightsPending=false;
    const info=readJson(Cinema.updateHighlights(),'null');
    if(!info?.text)return;
    beginDialog('highlights','Что нового в '+info.version);
    const list=el('ul','note');
    for(const text of info.text.split('|'))list.append(el('li','',text));
    const done=btn('Готово',closeDialog,'primary');
    modal.append(list,done);focus(done);
    Cinema.markHighlightsSeen(info.version);
}
initialProfile=afterFrame().then(loadInitialProfile);
if(mode==='tv'||mode==='mobile'){applyMode(mode);navigate('home',false);if(mode==='tv')focus(entry());}
else {drawChrome();modePicker(true);}
initialProfile.then(afterFrame).then(showUpdateHighlights);
setTimeout(()=>checkUpdate().then(info=>{
    if(info.newer && tab==='home' && category==='Все' && !currentItem && !dialog && !root.querySelector('.update-banner')){
        const banner=updateBanner();if(banner)root.prepend(banner);
    }
}).catch(()=>{}),4000);
// Phone: a sideways swipe on the home screen switches to the next or previous category, in «Моё» to the next section,
// unless it starts on something that scrolls sideways by itself (poster rows, the tab strip).
(function(){
    let start=null;
    document.addEventListener('touchstart',event=>{
        start=null;
        if(mode==='tv' || (tab!=='home' && tab!=='library') || currentItem || dialog || menuOpen || event.touches.length!==1)return;
        const target=event.target;
        if(target.closest && target.closest('.grid.row,.home-tabs,.library-sections,.cast-list,input,select,textarea,.veil,#tabs,#sidemenu'))return;
        const t=event.touches[0];start={x:t.clientX,y:t.clientY,time:Date.now()};
    },{passive:true});
    document.addEventListener('touchend',event=>{
        if(!start)return;
        const t=event.changedTouches[0], dx=t.clientX-start.x, dy=t.clientY-start.y;
        const quick=Date.now()-start.time<600;start=null;
        if(!quick || Math.abs(dx)<70 || Math.abs(dx)<Math.abs(dy)*2)return;
        if(tab==='library'){
            const next=librarySections[librarySections.indexOf(librarySection)+(dx<0?1:-1)];
            if(next)switchLibrary(next);
            return;
        }
        const names=Object.keys(categorySections), index=names.indexOf(category);
        const next=names[index+(dx<0?1:-1)];
        if(next)selectCategory(next);
    },{passive:true});
})();
