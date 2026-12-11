'use strict';

// Every title opened keeps its choices (source, release, way of watching) in localStorage, which has a fixed quota.
// When a write no longer fits, the choices of titles that are not in favourites, not in «Досмотреть» and not open now
// are dropped and the write is tried once more, so picking a source keeps working after thousands of titles.
const titleChoicePrefixes=['lastWay:','torrentChoice:','seriesSource:','series-alias:','series-source-v1:'];
function saveLocal(key,value){
    try{localStorage.setItem(key,value);}
    catch(error){
        if(error?.name!=='QuotaExceededError' || !forgetOldTitleChoices())throw error;
        localStorage.setItem(key,value);
    }
}
function forgetOldTitleChoices(){
    const profileSuffix=/@p[a-z0-9]{1,23}$/;
    const keys=[];
    for(let i=0;i<localStorage.length;i++)keys.push(localStorage.key(i));
    const kept=new Set();
    const keep=item=>{if(typeof item?.url==='string')kept.add(item.url);};
    for(const key of keys){
        if(key==='favorites' || key.startsWith('favorites@'))readJson(localStorage.getItem(key),'[]').forEach(keep);
    }
    if(Array.isArray(viewings))viewings.forEach(row=>keep(row?.item));
    keep(currentItem);
    const keptStores=new Set([...kept].map(url=>'series-source-v1:'+url));
    for(const key of keys){
        const base=key.replace(profileSuffix,'');
        if(base.startsWith('series-alias:') && kept.has(base.slice(13)))keptStores.add(localStorage.getItem(key));
    }
    const stale=keys.filter(key=>{
        const base=key.replace(profileSuffix,'');
        const prefix=titleChoicePrefixes.find(p=>base.startsWith(p));
        if(!prefix)return false;
        return prefix==='series-source-v1:'?!keptStores.has(base):!kept.has(base.slice(prefix.length));
    });
    stale.forEach(key=>localStorage.removeItem(key));
    return stale.length>0;
}

const navigation=[
    ['home','Главная','home'],['catalog','Каталог','catalog'],['movies','Фильмы','movie'],
    ['series','Сериалы','source'],['anime','Аниме','anime'],['continue','Досмотреть','history'],['downloads','Загрузки','download'],
    ['search','Поиск','search'],['library','Избранное','bookmark'],['settings','Настройки','settings']
];
let chromeMode;
function drawChrome(){
    const chrome=$('chrome');
    const tv=mode==='tv';
    if(chromeMode!==tv){
        chromeMode=tv;
        const scrim=el('div');
        scrim.id='menu-scrim';scrim.setAttribute('aria-hidden','true');scrim.onclick=()=>closeMenu();
        const menu=el('aside');
        menu.id='sidemenu';menu.setAttribute('aria-label','Разделы');
        if(tv){
            const head=el('div','menu-head');head.append(elBrand());menu.append(head);
            chrome.replaceChildren(scrim,menu);
        }else{
            const top=el('header','topbar');
            top.append(elBrand(),settingsButton());
            const nav=el('nav');nav.id='tabs';nav.setAttribute('aria-label','Разделы');
            // A floating capsule with the sections, the label shown only on the current one; search is a round button beside it.
            const capsule=el('div','nav-capsule');
            for(const id of ['home','downloads','library','search']){
                const [,name,symbol]=navigation.find(row=>row[0]===id);
                const label=id==='library'?'Моё':name;
                const button=ibtn(symbol,'',()=>id==='home'?homeNavigation():openSection(id),id==='search'?'nav-tab nav-search':'nav-tab',id==='home'?'Главная и меню':label);
                const graphic=el('span','tab-icon');graphic.append(button.firstChild);
                button.append(graphic);
                if(id!=='search')button.append(el('span','tab-label',label));
                button.dataset.tab=id;
                if(id==='home')button.setAttribute('aria-controls','sidemenu');
                (id==='search'?nav:capsule).append(button);
                if(id==='library')nav.append(capsule);
            }
            chrome.replaceChildren(top,nav,scrim,menu);
        }
        for(const [id,label,symbol] of navigation){
            const button=ibtn(symbol,label,()=>tv && !menuOpen?toggleMenu():openSection(id),'nav-entry');
            button.lastChild.className='drawer-label';button.dataset.menu=id;
            menu.append(button);
        }
    }
    for(const button of chrome.querySelectorAll('[data-tab],[data-menu]')){
        const current=button.dataset.tab===tab || button.dataset.menu===currentSection();
        button.classList.toggle('on',current);
        if(current)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
    }
    drawMenu();
    netBanner();
}
function drawMenu(){
    const menu=$('sidemenu');
    if(!menu)return;
    menu.classList.toggle('open',menuOpen);
    $('menu-scrim').classList.toggle('open',menuOpen);
    const tabHome=document.querySelector('[data-tab=home]');
    if(tabHome)tabHome.setAttribute('aria-expanded',String(menuOpen));
    menu.toggleAttribute('inert',mode!=='tv' && !menuOpen);
    for(const button of menu.querySelectorAll('button'))button.tabIndex=menuOpen?0:-1;
}
function elBrand(){
    const brand=el('div','brand');brand.append(icon('logo'),el('span','logo-text','Сеанс'));
    brand.firstChild.classList.add('logo-mark');
    return brand;
}
function playActions(label,alternate,play,externalByDefault=false){
    const actions=el('div','play-actions');
    actions.append(ibtn('play',label,()=>play(externalByDefault),'primary'));
    if(alternate){
        actions.append(btn(externalByDefault?'Во встроенном плеере':'В другом плеере',()=>play(!externalByDefault)));
    }
    return actions;
}
