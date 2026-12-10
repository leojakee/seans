'use strict';
const bundledSites = ['https://rukino.ru','https://serzon.com','https://antenna-tv.com','https://kinonox.com','https://gg.maxfilm3.link','https://www.lordtvserials.ru','https://w1.zona.im','https://lordfilm.movie','https://lordfilm.legal','https://lordfilm.org','https://lordfilmlive.com'];
const mirrorHints = new Set();
function siteName(url) { return new URL(url).hostname; }
function knownSites() {
    const saved=readJson(localStorage.getItem('sites'),'[]');
    return [...new Set([mirror,...bundledSites,...(Array.isArray(saved)?saved:[])])];
}
function searchSites() {
    const disabled=readJson(localStorage.getItem('disabledSites'),'[]');
    return knownSites().filter(site=>!disabled.includes(site));
}
function manageSearchSites() {
    beginDialog('manage-sites','Источники поиска');
    const disabled=new Set(readJson(localStorage.getItem('disabledSites'),'[]'));
    const choices=el('div');modal.append(el('p','note','Где искать фильмы. Хотя бы один источник остаётся включённым.'),choices,btn('Добавить сайт',()=>editSearchSite(),'secondary section'),btn('Готово',finishSiteSettings,'primary section'));
    function render(focusSite) {
        choices.replaceChildren();
        const enabled=searchSites();
        knownSites().forEach(site=>{
            const on=!disabled.has(site);
            const b=btn('',()=>{
                if(on)disabled.add(site);else disabled.delete(site);
                localStorage.setItem('disabledSites',JSON.stringify([...disabled]));
                if(results){refreshSearchOnReturn=true;results=null;}
                if(disabled.has(searchFilters.site))searchFilters.site='';
                render(site);
            },'option site-toggle');
            b.dataset.site=site;b.setAttribute('aria-pressed',String(on));b.disabled=on && enabled.length===1;
            b.append(el('strong','',sourceName(site)));if(sourceName(site)!==siteName(site))b.append(el('span','',siteName(site)));
            b.setAttribute('aria-label',sourceName(site)+(on?', включён':', выключен'));choices.append(b);
            if(!bundledSites.includes(site))choices.append(btn('Изменить '+sourceName(site),()=>editSearchSite(site),'subtle'));
        });
        focus([...choices.querySelectorAll('button')].find(b=>b.dataset.site===focusSite && !b.disabled) || choices.querySelector('button:not(:disabled)'));
    }
    render('');
}
function editSearchSite(site=''){
    beginDialog('edit-search-site',site?'Изменить сайт':'Добавить сайт');
    const input=el('input','address');
    input.type=site?'text':'url';input.value=site?sourceName(site):'';
    if(site)input.maxLength=80;
    input.placeholder=site?'Название':'https://';input.setAttribute('aria-label',site?'Название':'Адрес сайта');remoteInput(input);
    const status=el('p','note');status.setAttribute('role','status');
    const names=readJson(localStorage.getItem('siteNames'),'{}');
    const save=btn(site?'Сохранить':'Проверить и добавить',async()=>{
        const value=input.value.trim();
        if(!value){focus(input);return;}
        if(site){names[site]=value;localStorage.setItem('siteNames',JSON.stringify(names));manageSearchSites();return;}
        save.disabled=true;status.textContent='Проверяю каталог и поиск…';
        try{
            const url=new URL(value.includes('://')?value:'https://'+value);
            if(url.protocol!=='https:' || url.username || url.password)throw Error();
            const data=await catalogPage(url.origin);
            const title=data.items.find(row=>row.title)?.title;
            if(!title)throw Error();
            const found=await titlesAt(data.root,title);
            if(!found.items.some(row=>searchText(row.title)===searchText(title)))throw Error();
            if(!save.isConnected)return;
            rememberSite(data.root);
            if(results){refreshSearchOnReturn=true;results=null;}
            manageSearchSites();
        }catch(_){if(save.isConnected){status.textContent='Этот сайт не поддерживается';save.disabled=false;focus(input);}}
    },'primary');
    modal.append(input,status,save);
    if(site)modal.append(btn('Удалить',()=>{
        if(site===mirror){mirror=bundledSites[0];Cinema.setMirror(mirror);home=null;}
        const saved=readJson(localStorage.getItem('sites'),'[]').filter(s=>s!==site);
        localStorage.setItem('sites',JSON.stringify(saved));
        const disabled=readJson(localStorage.getItem('disabledSites'),'[]').filter(s=>s!==site);
        localStorage.setItem('disabledSites',JSON.stringify(disabled));
        if(!searchSites().length)localStorage.setItem('disabledSites',JSON.stringify(disabled.filter(s=>s!==mirror)));
        delete names[site];localStorage.setItem('siteNames',JSON.stringify(names));
        if(searchFilters.site===site)searchFilters.site='';
        if(results){refreshSearchOnReturn=true;results=null;}
        manageSearchSites();
    },'danger'));
    modal.append(btn('Назад',manageSearchSites,'subtle'));focus(input);
}
function finishSiteSettings() {
    settings();
}
function rememberSite(site) {
    const saved=knownSites().filter(s=>!bundledSites.includes(s) && s!==site);
    if(!bundledSites.includes(site))saved.unshift(site);
    localStorage.setItem('sites',JSON.stringify(saved));
}
function acceptCatalog(data) {
    rememberSite(data.root);
    (data.mirrors || []).forEach(url=>mirrorHints.add(url));
}
function switchSite(data) {
    acceptCatalog(data);
    Cinema.setMirror(data.root);mirror=data.root;home=data;category='Все';
}
function selectSite(data) {
    switchSite(data);results=null;query='';searchDraft='';detailCache.clear();
    searchFilters.site='';closeDialog();navigate('home');focus(entry());
}
// A mirror that timed out or failed rests for a while: 10 minutes after the first miss, doubling up to 2 hours.
// Resting mirrors are asked last, so a blocked or slow site does not hold up the catalogue again and again.
function siteHealth(){
    const saved=readJson(localStorage.getItem('siteHealth'),'{}');
    return saved && typeof saved==='object' && !Array.isArray(saved)?saved:{};
}
function markSite(site,ok){
    const health=siteHealth();
    if(ok){if(!health[site])return;delete health[site];}
    else health[site]={fails:Math.min((health[site]?.fails || 0)+1,5),at:Date.now()};
    try{localStorage.setItem('siteHealth',JSON.stringify(health));}catch(_){}
}
function siteResting(site,now=Date.now()){
    const entry=siteHealth()[site];
    if(!entry || !(entry.fails>0))return false;
    return now-entry.at<Math.min(10*60000*2**(entry.fails-1),2*3600000);
}
function healthyFirst(sites){
    return sites.filter(site=>!siteResting(site)).concat(sites.filter(site=>siteResting(site)));
}
const catalogPages=new Map();
function catalogPage(mirror,page=''){
    const key=JSON.stringify([mirror,page]);
    if(!catalogPages.has(key)){
        const loading=request('list',{mirror,page}).then(data=>{markSite(mirror,true);return data;},error=>{
            if(error.code!=='offline')markSite(mirror,false);
            throw error;
        }).finally(()=>catalogPages.delete(key));
        catalogPages.set(key,loading);
    }
    return catalogPages.get(key);
}
// Resolves with the first catalogue that answers. `running` are requests already under way (they count as lanes).
// A null token keeps looking even after the viewer moves to another screen.
function firstAvailableCatalog(sites,token,error,running=[]){
    return new Promise((resolve,reject)=>{
        let next=0, active=0, settled=false;
        const stale=()=>token!==null && token!==version;
        function watch(loading){
            active++;
            loading.then(data=>{
                if(settled)return;
                settled=true;
                if(stale())reject(error);else resolve(data);
            },()=>{active--;dispatch();});
        }
        function dispatch(){
            if(settled)return;
            if(stale() || (next===sites.length && active===0)){
                settled=true;reject(error);return;
            }
            while(active<3 && next<sites.length)watch(catalogPage(sites[next++]));
        }
        running.forEach(watch);
        dispatch();
    });
}
// How long the chosen mirror may think before backups are asked too. Whichever answers first becomes the mirror.
const catalogPatience=6000;
function catalogSlow(site){
    return new Promise((_,reject)=>setTimeout(()=>reject(Object.assign(new Error(siteName(site)+' отвечает слишком долго.'),{code:'slow'})),siteResting(site)?0:catalogPatience));
}
async function catalogWithFallback(token,quiet=false) {
    const preferred=mirror;
    const first=catalogPage(preferred);
    let data;
    try {
        data=await Promise.race([first,catalogSlow(preferred)]);
    } catch(originalError) {
        if(token!==version)throw originalError;
        const backups=healthyFirst(knownSites().filter(s=>s!==preferred));
        if(!backups.length)data=await first;
        else{
            if(!quiet)root.replaceChildren(note('Ищу рабочее зеркало…',siteName(preferred)+(originalError.code==='slow'?' отвечает медленно.':' не ответил.')));
            const failure=originalError.code==='slow'?first.then(()=>originalError,error=>error):Promise.resolve(originalError);
            first.catch(()=>{});
            data=await firstAvailableCatalog(backups,token,originalError,[first]).catch(async()=>{throw await failure;});
        }
    }
    if(token===version)switchSite(data);
    return data;
}
function settings() {
    if(dialog)closeDialog();
    if(tab==='settings')showSettings();else navigate('settings');
}
const playbackDefaults={
    video:{key:'defaultVideoPlayer',title:'Видеоплеер',builtIn:'Встроенный Media3',external:'Внешнее приложение',
        description:'Выбор применяется к прямым видеопотокам. Внешний плеер выбирает Android.'},
    torrent:{key:'defaultTorrentPlayer',title:'Открытие торрентов',builtIn:'В «Сеансе»',external:'Внешнее приложение',
        description:'В «Сеансе» раздачу скачивает встроенный движок «Сеанс Торрент» или ваш TorrServe, см. «Торрент-движок». Внешнее приложение выбирает Android.'}
};
// Which engine plays torrents inside «Сеанс»: the built-in one or a TorrServe app the user runs.
function torrentEngineLabel(){return Cinema.externalTorrServe()?'TorrServe':'Сеанс Торрент';}
function torrentEngineDialog(){
    beginDialog('torrent-engine','Торрент-движок');
    modal.append(el('p','note','«Сеанс Торрент» встроен в приложение: ничего ставить не нужно, скачиваются только части фильма рядом с местом просмотра, а кэш удаляется сам. TorrServe — отдельное приложение, его нужно установить и запустить.'));
    const selected=Cinema.externalTorrServe();
    for(const [external,label] of [[false,'Сеанс Торрент (встроенный)'],[true,'Внешний TorrServe']]){
        const choice=btn(label,()=>{
            Cinema.setExternalTorrServe(external);
            settings();
            focus([...root.querySelectorAll('.settings-row')].find(row=>row.firstElementChild?.textContent==='Торрент-движок'));
        },'option');
        choice.setAttribute('aria-pressed',String(selected===external));
        modal.append(choice);
    }
    focus(modal.querySelector('[aria-pressed=true]'));
}
function prefersExternal(type){
    return localStorage.getItem(playbackDefaults[type].key)==='external';
}
function playbackDefaultLabel(type){
    const config=playbackDefaults[type];
    return prefersExternal(type)?config.external:config.builtIn;
}
function playbackDefaultDialog(type){
    const config=playbackDefaults[type];
    const selected=prefersExternal(type)?'external':'builtIn';
    beginDialog('playback-default',config.title);
    modal.append(el('p','note',config.description));
    for(const key of ['builtIn','external']){
        const choice=btn(config[key],()=>{
            localStorage.setItem(config.key,key);
            settings();
            focus([...root.querySelectorAll('.settings-row')].find(row=>row.firstElementChild?.textContent===config.title));
        },'option');
        choice.setAttribute('aria-pressed',String(selected===key));
        modal.append(choice);
    }
    focus(modal.querySelector('[aria-pressed=true]'));
}
function settingGroup(title,...controls){
    const group=el('section','settings-group');
    group.append(el('h2','',title),...controls);
    return group;
}
function setting(label,action,value=''){
    const row=btn('',action,'settings-row');
    const end=el('span','settings-value');
    end.append(el('span','setting-caption',String(value)),icon('chevron'));
    row.append(el('span','',label),end);
    return row;
}
function settingSwitch(label,checked,change){
    const row=el('label','settings-row settings-switch');
    const input=el('input');input.type='checkbox';input.checked=checked;input.setAttribute('role','switch');
    input.onchange=()=>change(input.checked);
    row.append(el('span','',label),input,el('span','switch-track'));
    row.lastChild.setAttribute('aria-hidden','true');
    return row;
}
async function cacheDialog(){
    beginDialog('cache','Очистить кэш');
    const status=el('p','note','Считаю размер…');
    modal.append(status);
    async function measure(){
        const data=await request('cacheSize',{});
        const bytes=data.bytes+new Blob([localStorage.getItem('homeCache') || '']).size;
        return new Intl.NumberFormat('ru',{maximumFractionDigits:1}).format(bytes/1024)+' КБ';
    }
    try{
        const size=await measure();
        if(!status.isConnected)return;
        status.textContent='Картинки и сохранённый каталог занимают '+size+'.';
        const clear=btn('Очистить',async()=>{
            clear.disabled=true;
            try{
                await request('clearCache',{});
                cacheGeneration++;
                localStorage.removeItem('homeCache');
                home=null;feeds.clear();detailCache.clear();catalogPages.clear();movieMetadata.clear();
                status.textContent='Кэш очищен. Занято '+await measure()+'.';
                if(status.isConnected){clear.remove();const done=btn('Готово',closeDialog);modal.append(done);focus(done);}
            }catch(_){status.textContent='Не удалось очистить кэш.';clear.disabled=false;}
        },'danger');
        modal.append(clear);focus(clear);
    }catch(_){if(status.isConnected)status.textContent='Не удалось определить размер кэша.';}
}
function showSettings() {
    const page=el('section','settings-page');
    const available=()=>updateInfo?.newer?'есть '+updateInfo.latest:'';
    const updates=setting('Проверить обновления',updateDialog,available());
    page.append(pageHeader('Настройки'),
        settingGroup('Интерфейс и просмотр',
            setting('Режим',()=>modePicker(false),mode==='tv'?'Телевизор':'Телефон'),
            ...(mode==='tv'?[setting('Размер интерфейса',tvSizeDialog,tvSizeLabel())]:[]),
            setting('Плитки',()=>tilesDialog(),tileLabel()),
            setting('Видеоплеер',()=>playbackDefaultDialog('video'),playbackDefaultLabel('video')),
            setting('Открытие торрентов',()=>playbackDefaultDialog('torrent'),playbackDefaultLabel('torrent')),
            setting('Торрент-движок',torrentEngineDialog,torrentEngineLabel()),
            settingSwitch('Смотреть только через торрент',torrentOnly(),value=>setTorrentOnly(value)),
            settingSwitch('Всегда максимальное качество',Cinema.maximumQuality(),value=>Cinema.setMaximumQuality(value)),
            settingSwitch('Уведомления о новых сериях',Cinema.episodeAlerts(),value=>Cinema.setEpisodeAlerts(value)),
            ...(tmdbAvailable()?[settingSwitch('Жанры на главной',genreShelvesEnabled(),
                value=>localStorage.setItem('genreShelves',String(value)))]:[])),
        settingGroup('Источники',
            setting('Источники поиска',manageSearchSites,searchSites().length),
            setting('Основной каталог',catalogSettings),
            setting('Поиск раздач (JacRed)',()=>jacRedDialog(),siteName(Cinema.jacRed())),
            setting('ПоискКино',metadataSettings,Cinema.metadataEnabled()?'Подключён':'Подключить')),
        settingGroup('Загрузки',setting('Автоочистка досмотренных загрузок',downloadCleanupSettings,
            downloadCleanupLabel(Cinema.downloadCleanupDays()))),
        settingGroup('Хранилище',setting('Очистить кэш',cacheDialog)),
        settingGroup('Поддержка',...(feedbackEnabled()?[setting('Обратная связь',feedbackDialog,'Ошибка или идея')]:[]),
            setting('Отправить отчёт',errorReport)),
        settingGroup('Обновления',updates,settingSwitch('Бета-версии',Cinema.betaUpdates(),async value=>{
            Cinema.setBetaUpdates(value);updateInfo=null;
            const caption=updates.querySelector('.setting-caption');caption.textContent='';
            try{await checkUpdate(true);}catch(_){}
            if(Cinema.betaUpdates()===value)caption.textContent=available();
        })));
    page.append(componentCredits());
    root.replaceChildren(page);
    if(tmdbAvailable()){
        const credits=el('section','credits');
        const logo=img('https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg');
        logo.width=86;logo.alt='TMDB';
        credits.append(el('h3','','Данные о фильмах'),logo,el('p','note','This product uses the TMDB API but is not endorsed or certified by TMDB.'));
        page.append(credits);
    }
    if(mode==='tv')focus(page.querySelector('.settings-row'));
}
// Фирменные модули и то, из чего они собраны: лицензии требуют назвать авторов.
const componentSources=[
    ['Сеанс Видео','Интерфейс плеера: AnixApp, © Maks1mio, PolyForm Noncommercial 1.0.0','https://github.com/Anixapp-Community/anixapp'],
    ['Сеанс Видео','Воспроизведение: AndroidX Media3 (ExoPlayer), Apache 2.0','https://github.com/androidx/media'],
    ['Сеанс Видео','Программные декодеры звука и видео (AC3, E-AC3, TrueHD, H.264, HEVC): FFmpeg через NextLib, GPL-3.0','https://github.com/anilbeesetti/nextlib'],
    ['Сеанс Видео','Иконки плеера: Lucide, ISC','https://lucide.dev'],
    ['Сеанс Торрент','Торрент-движок: libtorrent (Arvid Norberg), BSD-3-Clause','https://github.com/arvidn/libtorrent'],
    ['Сеанс Торрент','Связка libtorrent для Java и Android: FrostWire jlibtorrent, MIT','https://github.com/frostwire/frostwire-jlibtorrent'],
];
function componentCredits(){
    const box=el('details','component-credits');
    box.append(el('summary','','Из чего собран «Сеанс»'));
    const list=el('ul','component-list');
    for(const [module,text,url] of componentSources){
        const row=el('li');
        row.append(el('b','',module+'. '),document.createTextNode(text+' '),
            btn('Открыть',()=>Cinema.openProject(url),'subtle'));
        list.append(row);
    }
    box.append(list);
    return box;
}
function errorReport(){
    beginDialog('error-report','Отправить отчёт');
    const report=Cinema.errorReport();
    const entries=readJson(Cinema.errorEntries(),'[]');
    if(entries.length){
        const list=el('ul','report-errors');
        const summaries=[...new Set(entries.reverse().filter(Boolean).map(entry=>errorSummary(entry)))];
        for(const summary of summaries.slice(0,5))list.append(el('li','',summary));
        modal.append(list);
    }else modal.append(el('p','note','Ошибок в журнале пока нет.'));
    const share=ibtn('external','Поделиться текстом',()=>Cinema.shareReport(report),'primary');
    modal.append(share);focus(share);
}
function feedbackEnabled(){return typeof Cinema.feedbackEnabled==='function' && Cinema.feedbackEnabled();}
const feedbackKinds=['Ошибка','Идея','Другое'];
function feedbackDialog(){
    beginDialog('feedback','Обратная связь');
    let kind=feedbackKinds[0];
    const kinds=el('div','segment-options feedback-kinds');
    kinds.setAttribute('role','group');kinds.setAttribute('aria-label','Тип сообщения');
    for(const value of feedbackKinds){
        const option=btn(value,()=>{
            kind=value;
            for(const node of kinds.children)node.setAttribute('aria-pressed',String(node===option));
        },'option');
        option.setAttribute('aria-pressed',String(value===kind));kinds.append(option);
    }
    const text=el('textarea','address feedback-text');text.rows=4;text.maxLength=2000;
    text.placeholder='Что случилось или что сделать лучше?';text.setAttribute('aria-label','Сообщение');remoteInput(text);
    const contact=el('input','address');contact.maxLength=100;
    contact.placeholder='Telegram или почта для ответа, необязательно';contact.setAttribute('aria-label','Контакт');remoteInput(contact);
    const status=el('p','note','Вместе с сообщением уйдут версия приложения, модель устройства и последние ошибки.');
    status.setAttribute('role','status');
    const place=currentItem?.title?[currentItem.title,activeEpisode || currentItem.url].filter(Boolean).join(' · '):'';
    const send=btn('Отправить',async()=>{
        const message=text.value.trim();
        if(message.length<3){status.textContent='Напишите хотя бы пару слов.';focus(text);return;}
        send.disabled=true;status.textContent='Отправляем…';
        try{
            await request('feedback',{kind,text:message,contact:contact.value.trim(),mode,place});
            beginDialog('feedback-sent','Спасибо!');
            const done=btn('Готово',closeDialog,'primary');
            modal.append(el('p','note','Сообщение отправлено. Мы его прочитаем.'),done);focus(done);
        }catch(error){
            send.disabled=false;
            status.textContent='Не отправилось: '+(error.message || 'нет связи')+'. Попробуйте ещё раз.';
            focus(send);
        }
    },'primary');
    modal.append(kinds,text,contact,status,send);focus(text);
}
function errorSummary({at,operation,type},now=new Date()){
    const catalog=['list','search','tmdbNew','tmdbTitle','tmdbSearch','tmdbGenres','kinopoisk'];
    const messages={detail:'Не загрузилась карточка',torrentFiles:'Не загрузились файлы раздачи',
        torrents:'Не загрузились раздачи',playback:'Ошибка воспроизведения',download:'Ошибка загрузки видео',
        offlineDownload:'Ошибка в загрузках',update:'Не удалось проверить обновления',
        profileBackup:'Не удалось сохранить профиль',profileRestore:'Не удалось восстановить профиль'};
    const title=catalog.includes(operation)?'Каталог не ответил':
        Object.prototype.hasOwnProperty.call(messages,operation)?messages[operation]:'Ошибка приложения';
    const reason=type==='UnavailableException'?'TorrServe не запущен':type==='NoPeersException'?'у раздачи нет участников':
        /Timeout/i.test(type)?'таймаут':type==='UnknownHostException'?'нет связи с сервером':
        /^SSL/.test(type)?'ошибка сертификата':type==='HttpStatusException'?'ошибка сервера':'';
    const date=new Date(at);
    const time=Number.isNaN(date.getTime())?'':date.toDateString()===now.toDateString()?'сегодня '+date.toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'}):
        date.toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
    return (time?time+' · ':'')+title+(reason?' ('+reason+')':'');
}
function downloadCleanupLabel(days){return days?'Через '+days+' '+plural(days,'день','дня','дней'):'Выключена';}
function downloadCleanupSettings(){
    beginDialog('download-cleanup','Автоочистка загрузок');
    modal.append(el('p','note','Удалять досмотренные загрузки через выбранное число дней.'));
    const current=Cinema.downloadCleanupDays(), periods=[0,1,3,7,14,30];
    function save(days){
        Cinema.setDownloadCleanupDays(days);settings();
        focus([...root.querySelectorAll('.settings-row')].find(button=>button.firstChild.textContent==='Автоочистка досмотренных загрузок'));
    }
    const segments=el('div','segment-options cleanup-periods');
    segments.setAttribute('role','group');segments.setAttribute('aria-label','Срок автоочистки');
    for(const days of periods){
        const row=btn(days?String(days)+(days===30?' дней':''):'Выкл',()=>save(days),'option');
        row.setAttribute('aria-label',downloadCleanupLabel(days));
        row.setAttribute('aria-pressed',String(current===days));segments.append(row);
    }
    modal.append(segments);
    const custom=btn('',()=>{
        beginDialog('download-cleanup-custom','Удалять через сколько дней?');
        const input=el('input','address');input.inputMode='numeric';input.maxLength=3;
        input.value=current || '';input.setAttribute('aria-label','Число дней');
        remoteInput(input);
        const status=el('p','note');status.setAttribute('role','status');
        const saveButton=btn('Сохранить',()=>{
            const value=input.value.trim();
            if(!/^\d{1,3}$/.test(value) || Number(value)<1 || Number(value)>365){
                status.textContent='Введите число от 1 до 365.';focus(input);return;
            }
            save(Number(value));
        },'primary');
        modal.append(input,status,saveButton);focus(input);
    },'option');
    custom.append(el('strong','','Другой срок…'));
    if(!periods.includes(current))custom.append(el('span','',downloadCleanupLabel(current)));
    custom.setAttribute('aria-pressed',String(!periods.includes(current)));modal.append(custom);
    focus(modal.querySelector('[aria-pressed=true]'));
}
function catalogSettings(scanNow=false){
    beginDialog('catalog-settings','Основной каталог');
    modal.append(el('p','note',tmdbAvailable()?'Резервный каталог для полки «Новое».':
        'Сайт, из которого заполняется полка «Новое в каталоге». Поиск использует все включённые источники.'));
    const input=el('input','address');input.type='url';input.setAttribute('aria-label','Адрес зеркала');input.value=mirror;remoteInput(input);
    const info=el('p','note');info.setAttribute('role','status');
    const save=btn('Проверить и сохранить',async()=>{
        let address;
        try {
            const value=input.value.trim();
            address=new URL(value.includes('://')?value:'https://'+value);
            if(address.protocol!=='https:' || address.username || address.password)throw Error();
        }catch(_){info.textContent='Введите HTTPS-адрес зеркала.';return;}
        save.disabled=true;info.textContent='Проверяю каталог…';
        try {const data=await request('list',{mirror:address.origin});if(save.isConnected)selectSite(data);}
        catch(e){if(save.isConnected)info.textContent=e.message;}
        finally{save.disabled=false;}
    },'primary');
    const checked=el('div','mirror-list'), summary=el('p','note');
    const scan=btn('Найти рабочие зеркала',async()=>{
        scan.disabled=true;checked.replaceChildren();summary.textContent='Проверяю каталоги…';
        const visited=new Set(), canonical=new Set();
        async function check(site) {
            visited.add(site);
            const row=el('div','mirror-row'),name=el('strong','',siteName(site)),status=el('span','note','Проверяю…');
            if(site===mirror)row.classList.add('current');
            row.append(name,status);checked.append(row);
            try {
                const data=await request('list',{mirror:site});
                if(!scan.isConnected)return;
                acceptCatalog(data);
                if(canonical.has(data.root)){row.remove();return;}
                canonical.add(data.root);
                const current=data.root===mirror;
                const choose=btn(current?'Выбран':'Выбрать',()=>selectSite(data),'chip');
                choose.setAttribute('aria-pressed',String(current));
                name.textContent=siteName(data.root);status.textContent='Каталог доступен';row.append(choose);
            }catch(e){if(scan.isConnected){status.textContent=e.message;row.classList.add('failed');}}
        }
        await Promise.all(knownSites().map(check));
        if(!scan.isConnected)return;
        const announced=[...mirrorHints].filter(site=>!visited.has(site)).slice(0,4);
        await Promise.all(announced.map(check));
        if(!scan.isConnected)return;
        summary.textContent='Доступно каталогов: '+canonical.size+' из '+visited.size;
        scan.disabled=false;
    });
    scan.classList.add('secondary');
    const actions=el('div','wrap');actions.append(save,scan);
    modal.append(input,info,actions,summary,checked);focus(save);if(scanNow===true)scan.click();
}
function jacRedOrigin(raw){
    const url=new URL(raw.trim());
    if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash || url.pathname!=='/')throw Error();
    return url.origin;
}
function jacRedDialog(done=settings){
    beginDialog('jacred','Поиск раздач (JacRed)');
    const field=el('input','address');field.type='url';field.value=Cinema.jacRed();field.setAttribute('aria-label','HTTPS-адрес JacRed');remoteInput(field);
    const status=el('p','note');status.setAttribute('role','status');
    const save=btn('Проверить и сохранить',async()=>{
        let url;try{url=jacRedOrigin(field.value);}catch(_){status.textContent='Введите HTTPS-адрес сервиса без пути.';return;}
        save.disabled=true;status.textContent='Проверяю поиск раздач…';
        try{await request('checkJacRed',{url});if(save.isConnected)done();}
        catch(_){if(save.isConnected){status.textContent='JacRed не ответил или вернул неподдерживаемый ответ.';save.disabled=false;focus(field);}}
    },'primary');
    modal.append(field,status,save,btn('Сбросить адрес',()=>{Cinema.resetJacRed();done();},'subtle'));focus(field);
}
function metadataSettings(){
    beginDialog('metadata-settings','ПоискКино');
    const input=el('input','address');input.type='password';input.autocomplete='off';input.placeholder='API-ключ';
    input.setAttribute('aria-label','API-ключ ПоискКино');remoteInput(input);
    const status=el('p','note',Cinema.metadataEnabled()?'Ключ сохранён на устройстве.':'Ключ выдаёт Telegram-бот @poiskkinodev_bot.');
    const actions=el('div','wrap');
    actions.append(btn('Сохранить',()=>{
        const key=input.value.trim();
        if(!/^[A-Za-z0-9_-]{8,256}$/.test(key)){status.textContent='Проверьте формат API-ключа.';return;}
        Cinema.setMetadataKey(key);movieMetadata.clear();settings();
    },'primary'));
    if(Cinema.metadataEnabled())actions.append(btn('Отключить',()=>{Cinema.setMetadataKey('');movieMetadata.clear();settings();},'danger'));
    modal.append(status,input,actions);focus(mode==='tv'?actions.querySelector('button'):input);
}

function sourceName(url) {
    const host=siteName(url);
    return readJson(localStorage.getItem('siteNames'),'{}')[url] || ({'gg.maxfilm3.link':'MaxFilm','www.lordtvserials.ru':'LordTVSerials','w1.zona.im':'Zona','rukino.ru':'Rukino','serzon.com':'Зона сериалов','antenna-tv.com':'Антенна','kinonox.com':'Kinonox'})[host] || host;
}
const titleRequests=new Map();
function titlesAt(site,term) {
    const key=JSON.stringify([site,term]);
    if(titleRequests.has(key))return titleRequests.get(key);
    const pending=request('list',{mirror:site,query:term});
    titleRequests.set(key,pending);
    const clear=()=>{if(titleRequests.get(key)===pending)titleRequests.delete(key);};
    pending.then(()=>setTimeout(clear,60000),clear);
    return pending;
}
function otherSites(external,reason=''){
    if(typeof external!=='boolean')external=prefersExternal('video');
    const item=currentItem;if(!item)return;
    const tmdb=tmdbTitle(item.url);
    const current=new URL(item.url).origin;
    const releaseYear=item.year || (detail && detail.year) || '';
    const ctx=seriesContext();
    const movie=!ctx && item.kind!=='Сериал' && !seasons.length && !episodes.length;
    const hint=ctx?{season:ctx.season,episode:ctx.episode}:
        {season:partNumber(seasons.find(s=>s.url===sectionPage)),episode:partNumber(episodes.find(e=>e.url===activeEpisode))};
    const suggested=ctx && sourcePreferences(ctx).suggestion;
    beginDialog('other-sites',ctx?'Сайты с этой серией':movie || tmdb?'Выберите источник':item.title);
    const list=el('div','source-options'),status=el('p','note'),done=btn('Закрыть',closeDialog,'subtle');
    const players=el('div','source-options'), retryList=el('div','wrap source-retries');
    // A series takes its torrent as its source, so the page then lists the release's own episodes.
    const torrents=ibtn('torrent','Через торрент',()=>item.kind==='Сериал'?seriesTorrentPicker(item,releaseYear,closeDialog):
        torrentDialog(item,releaseYear,hint),'secondary');
    const extras=el('div','wrap source-extras');
    extras.append(torrents,ibtn('external',external?'Встроенный плеер':'В другом плеере',()=>otherSites(!external),'secondary'));
    if(ctx){
        const heading=[item.title,hint.season?'Сезон '+hint.season:'',hint.episode?'Серия '+hint.episode:''].filter(Boolean).join(' · ');
        modal.append(el('p','',heading));
        if(reason)modal.append(el('p','note',reason));
        modal.append(players,list,status);
    }else if(movie || tmdb)modal.append(el('p','',item.title),players,list,status);
    else modal.append(list,status,players);
    if(external)modal.append(el('p','note','Для внешнего видеоплеера'));
    modal.append(retryList,extras);
    status.setAttribute('role','status');
    const found=new Set([current]), shown=new Set([item.url]);
    const checkedPlayers=new Set();
    let pendingPlayers=0,scanning=true;
    const counts=el('p','note');if(ctx || movie)status.before(counts);
    function updateCount(){
        if(!counts.isConnected)return;
        counts.textContent=pendingPlayers?'Проверяю плееры…':!scanning && !players.querySelector('[data-provider]')?'Для этого просмотра плееры не найдены.':'';
    }
    function addOption(route,option){
        const p=option.p;
        if(external && isWebsite(p))return;
        const key=JSON.stringify(route);
        if([...players.querySelectorAll('[data-route]')].some(b=>b.dataset.route===key))return;
        const previous=sameRoute(suggested,route);
        const b=btn('',()=>{
            if(ctx){launchSeries(ctx,route,option,external,true);return;}
            closeDialog();
            const data={page:detail?.page || item.url,sourcePage:option.page,title:item.title,players:[p],saveOffline:consumeSave()};
            Cinema.play(JSON.stringify(item),JSON.stringify(data),0,external);
        },'option');
        b.dataset.route=key;b.dataset.provider=p.label;
        b.dataset.website=String(isWebsite(p));
        if(previous)b.dataset.previous='';
        b.append(el('strong','',p.label));
        if(previous)b.setAttribute('aria-current','true');
        const catalog=route.method==='detail'?sourceName(route.base):route.method==='vibix'?'Kinonox':'';
        const quality=external?'Качество выбирается во внешнем плеере':
            isWebsite(p) && p.type!=='widgetMenu' && p.label!=='Collaps'?'Качество в меню сайта':'';
        b.append(el('span','',[previous?'Прошлый выбор':'',catalog,isWebsite(p)?'Плеер сайта':external?'Внешний плеер':'Встроенный плеер',quality].filter(Boolean).join(' · ')));
        const note=editionNote(p);if(note)b.append(el('span','edition-note',note+' · полнота этой копии не проверена'));
        const firstWebsite=!isWebsite(p) && players.querySelector('[data-website=true]:not([data-previous])');
        if(previous)players.prepend(b);
        else if(firstWebsite)firstWebsite.before(b);
        else players.append(b);
        if(mode==='tv' && document.activeElement===done && players.querySelectorAll('[data-route]').length===1)focus(b);
    }
    function checkCatalog(candidate){
        function show(d){
            for(const p of d.players){
                if(p.type==='kinonoxWeb'){continue;} // The dedicated Vibix lookup handles this source.
                addOption(catalogRoute(candidate.url,p),{p,page:d.page});
            }
            if(movie && d.website && !d.players.some(p=>p.url===d.website)){
                const p={label:'Zona',type:'site',url:d.website};
                addOption(catalogRoute(candidate.url,p),{p,page:d.page});
            }
        }
        if(detail && candidate.url===(detail.seriesCatalogBase || item.url)){show(detail);return;}
        pendingPlayers++;updateCount();
        (movie?getDetail(candidate.url):episodePage(ctx,candidate.url).then(page=>page?getDetail(page):null))
            .then(d=>{if(d && players.isConnected)show(d);})
            .catch(()=>{if(players.isConnected)catalogRetry(candidate);})
            .finally(()=>{pendingPlayers--;updateCount();});
    }
    function catalogRetry(candidate){
        const b=btn(sourceName(candidate.url)+' · повторить',()=>{b.remove();checkCatalog(candidate);},'chip');
        retryList.append(b);
    }
    function checkPlayer(provider,args){
        if(item.kind==='Сериал' && !ctx)return;
        if(ctx && (external || (ctx.activeEpisode && !(hint.season && hint.episode))))return;
        if(checkedPlayers.has(provider))return;
        checkedPlayers.add(provider);
        const placeholder=el('div','note');players.append(placeholder);
        async function load(){
            pendingPlayers++;updateCount();
            placeholder.replaceChildren(el('span','',provider+' · проверяю…'));
            try{
                const p=await request(provider.toLowerCase(),Object.assign({},args,hint));
                if(!placeholder.isConnected)return;
                if(!p.url){placeholder.remove();return;}
                if(ctx || movie){
                    placeholder.remove();
                    addOption({method:provider.toLowerCase(),base:args.id || args.page,label:provider},{p,page:detail?.page || item.url});
                    return;
                }
                const button=btn('',()=>{
                    closeDialog();
                    const data={page:detail?detail.page:item.url,title:activeEpisode && detail?detail.title:item.title,players:[p],saveOffline:consumeSave()};
                    Cinema.play(JSON.stringify(item),JSON.stringify(data),0,false);
                },'option');
                button.dataset.provider=provider;
                const part=hint.episode?' · сезон '+hint.season+', серия '+hint.episode:'';
                button.append(el('strong','',provider),el('span','','Онлайн-плеер'+part));
                placeholder.replaceChildren(button);
            }catch(e){
                if(placeholder.isConnected){
                    const retry=btn(provider+' · повторить',()=>{
                        retry.remove();players.append(placeholder);load();
                    },'chip');retry.title=e.message;
                    placeholder.remove();retryList.append(retry);
                }
            }finally{pendingPlayers--;updateCount();}
        }
        load();
    }
    function discover(candidate){
        const u=new URL(candidate.url);
        const kp=kinopoiskId(candidate,candidate===item?detail:null);
        if(kp)checkPlayer('Collaps',{id:kp});
        if(u.origin==='https://kinonox.com')checkPlayer('Vibix',{page:candidate.url});
    }
    function row(candidate,chosen) {
        if(ctx || movie){checkCatalog(candidate);return;}
        const site=new URL(candidate.url).origin;
        const button=btn('',()=>{
            closeDialog();if(chosen)return;
            localStorage.setItem('preferredSite',site);openItem(candidate,candidate.url,titleButton,releaseYear && releaseYear===candidate.year?hint:null);
        },'option');
        button.dataset.site=site;
        button.append(el('strong','',sourceName(site)),el('span','',[chosen?'Открыт сейчас':'',site==='https://antenna-tv.com'?'Плеер сайта':meta(candidate)].filter(Boolean).join(' · ')));
        if(chosen)button.setAttribute('aria-current','true');
        list.append(button);
        if(site==='https://rukino.ru'){
            const info=chosen && detail?Promise.resolve(detail):getDetail(candidate.url);
            info.then(d=>{if(button.isConnected && d.players.some(editionNote))button.append(el('span','edition-note','RUTUBE · возможны сокращения'));}).catch(()=>{});
        }
    }
    function add(candidate) {
        const site=new URL(candidate.url).origin;
        const id=kinopoiskId(candidate,null);
        if(ctx && ctx.id && id && id!==ctx.id)return;
        const name=searchText(candidate.title);
        const titleMatches=name===searchText(item.title) || (tmdb && item.originalTitle && name===searchText(item.originalTitle));
        if(shown.has(candidate.url) || site===current || !titleMatches || candidate.kind!==item.kind ||
            (releaseYear && String(candidate.year)!==String(releaseYear)))return;
        if(ctx && releaseYear && candidate.year===releaseYear)linkSeries([item,candidate],ctx.id);
        shown.add(candidate.url);found.add(site);row(candidate,false);
        if(releaseYear && candidate.year===releaseYear)discover(candidate);
    }
    if(!tmdb){row(item,true);discover(item);}
    const seriesBase=ctx?.detail.seriesCatalogBase;
    if(seriesBase){
        shown.add(seriesBase);found.add(new URL(seriesBase).origin);
        checkCatalog({url:seriesBase});
        if(ctx.id)checkPlayer('Collaps',{id:ctx.id});
    }
    focus((ctx || movie?players:list).querySelector('button') || done);
    if(results)for(const site of results.sites)if(searchSites().includes(site.site))site.items.forEach(add);
    const remaining=searchSites().filter(site=>!found.has(site));
    const failed=[];
    function scan(sites) {
        let pending=sites.length;
        function refresh() {
            scanning=pending>0;updateCount();
            status.replaceChildren();
            if(pending){status.textContent='Проверяю каталоги · осталось '+pending;return;}
            if(!ctx && found.size===1)status.append(el('span','','В других проверенных каталогах совпадений нет. '));
            const previousRetry=retryList.querySelector('[data-catalog-retry]');
            if(previousRetry)previousRetry.remove();
            if(failed.length){
                const retry=btn('Повторить для недоступных · '+failed.length,()=>{retry.remove();scan(failed.splice(0));},'chip');
                retry.dataset.catalogRetry='';retryList.append(retry);
            }
        }
        refresh();for(const site of sites){
            titlesAt(site,item.title).then(data=>{
                if(!list.isConnected)return null;
                data.items.forEach(add);
                if(tmdb && !found.has(site) && item.originalTitle && searchText(item.originalTitle)!==searchText(item.title))
                    return titlesAt(site,item.originalTitle).then(result=>{if(list.isConnected)result.items.forEach(add);});
                return null;
            }).catch(()=>failed.push(site))
                .then(()=>{pending--;if(list.isConnected)refresh();});
        }
    }
    scan(remaining);
}

function savedTorrent(item){
    if(item.kind!=='Сериал')return null;
    return readJson(localStorage.getItem(storeKey('seriesTorrents')),'[]').find(row=>row.url===item.url) || null;
}
function rememberTorrent(item,release){
    if(item.kind!=='Сериал')return;
    const key=storeKey('seriesTorrents');
    const previous=readJson(localStorage.getItem(key),'[]');
    const current={url:item.url,title:release.title,magnet:release.magnet,
        ...(release.episodes?{episodes:release.episodes,tracker:release.tracker,uploader:release.uploader}:{})};
    localStorage.setItem(key,JSON.stringify([current,...previous.filter(row=>row.url!==item.url)].slice(0,30)));
    rememberWay(item,'torrent',torrentChoice(item).label || 'торрент');
}
const englishTitles=new Map();
// TorrentGalaxy knows only latin names: the original title, a latin catalogue title or the TMDB original name.
function englishTitle(item,year){
    const latin=text=>/[a-z]/i.test(text || '') && !/[а-яё]/i.test(text || '');
    if(latin(item.originalTitle))return Promise.resolve(item.originalTitle);
    if(latin(item.title))return Promise.resolve(item.title);
    if(!tmdbAvailable() || !item.title)return Promise.resolve('');
    const key=item.kind+'|'+year+'|'+item.title;
    if(!englishTitles.has(key)){
        if(englishTitles.size>=40)englishTitles.delete(englishTitles.keys().next().value);
        englishTitles.set(key,request('tmdbSearch',{query:item.title}).then(data=>{
            const found=data.items.filter(entry=>entry.kind===item.kind && latin(entry.originalTitle) &&
                (!year || !entry.year || Math.abs(+entry.year-+year)<=1) &&
                (searchText(entry.title)===searchText(item.title) || searchText(entry.originalTitle)===searchText(item.title)));
            return found[0]?.originalTitle || '';
        }).catch(()=>{englishTitles.delete(key);return '';}));
    }
    return englishTitles.get(key);
}
function torrentSources(data){
    const searched=data.searched || ['JacRed'];
    return searched.filter(name=>!(data.failed || []).includes(name)).join(' и ') || searched.join(' и ');
}
// options.pick: a series chooses its source here; the release goes to pick instead of opening its files.
// options.back: where «Назад» leads.
function torrentDialog(item,year,hint,external=prefersExternal('torrent'),options={}){
    const choosing=typeof options.pick==='function';
    beginDialog('torrent-list',choosing?'Раздачи':'Раздачи · '+item.title);
    const info=el('p','note'),list=el('div','source-options'),backButton=ibtn('back','Назад',options.back || (()=>wayBack()),'subtle section');
    const switchMode=choosing?null:ibtn('external',external?'Выбирать файлы в «Сеансе»':'Открывать во внешнем приложении',
        ()=>torrentDialog(item,year,hint,!external),'subtle');
    const extras=el('div','wrap source-extras');extras.append(...[switchMode,backButton].filter(Boolean));
    const saved=savedTorrent(item);
    if(choosing)modal.append(el('p','',item.title));
    else if(saved && !external)modal.append(btn('Продолжить с выбранной раздачей',()=>{
        localTorrentDialog(item,saved,()=>torrentDialog(item,year,hint,false),hint);
    },'primary'));
    modal.append(info,list,extras);if(mode==='tv')focus(backButton);
    async function load(){
        info.textContent='Ищу раздачи в JacRed и TorrentGalaxy…';list.replaceChildren();
        modal.querySelector('.release-controls')?.remove();
        try{
            const english=await englishTitle(item,year);
            if(!list.isConnected)return;
            // The episode guide says how many episodes each season has; a series without one still lists its releases.
            const [data,guide]=await Promise.all([request('torrents',{title:item.title,english,kind:item.kind,year,season:hint.season}),
                choosing?episodeGuide(item,year).catch(()=>({})):Promise.resolve({})]);
            if(!list.isConnected)return;
            const context=hint.season?' · сезон '+hint.season:'';
            const failed=(data.failed || []).length?' '+data.failed.join(' и ')+' не ответил.':'';
            info.textContent=data.items.length?torrentSources(data)+' · найдено: '+data.items.length+context+failed+
                (choosing?'. Серии выбранной раздачи появятся на странице сериала.':
                external?'. Раздача откроется во внешнем приложении.':item.kind==='Сериал'?'. После выбора откроется список серий.':'. После выбора откроется список видео.'):'Раздач для этого названия'+context+' не найдено.';
            if(!data.items.length){
                info.textContent='Раздач'+(hint.season?' для сезона '+hint.season:'')+' пока нет.';list.append(btn('Повторить',load));
                if(mode==='tv' && (!modal.contains(document.activeElement) || document.activeElement===backButton))focus(list.firstChild);
                return;
            }
            const support=readJson(Cinema.videoSupport(),'{}');
            const rows=data.items.map(release=>{
                const tags=parseReleaseTitle(release.title,release.tracker);
                const row={release,tags,unsupported:unsupportedFormat(release.title,tags,support)};
                if(choosing)row.coverage=coverageSummary(releaseSeasons(release,tags,guide));
                return row;
            });
            const controls=el('div','release-controls');
            list.before(controls);
            const key=item.kind==='Сериал'?storeKey('releaseFilters:'+item.url):null;
            const savedFilters=readJson(localStorage.getItem(key || storeKey('releaseFilters')),'{}');
            let quality=rows.some(r=>r.tags.quality===savedFilters.quality)?savedFilters.quality:'';
            let studio=rows.some(r=>r.tags.studios.includes(savedFilters.studio))?savedFilters.studio:'';
            let language=rows.some(r=>matchesLanguage(r.tags,savedFilters.language))?savedFilters.language || '':'';
            let subtitles=rows.some(r=>matchesSubtitles(r.tags,savedFilters.subtitles))?savedFilters.subtitles || '':'';
            let order=choosing?'coverage':'seeds',visible=[];
            function persist(){localStorage.setItem(key || storeKey('releaseFilters'),JSON.stringify({quality,studio,language,subtitles}));}
            const sort=el('select','address');
            sort.setAttribute('aria-label','Сортировка раздач');
            for(const [value,label] of [...(choosing?[['coverage','Сначала полные']]:[]),['seeds','По раздающим'],['quality','По качеству'],['size','По размеру']]){
                const option=el('option','',label);option.value=value;sort.append(option);
            }
            sort.value=order;
            controls.append(sort);
            // values: [value,label] pairs; the first chip ('') shows everything.
            function filters(label,values,selected,change){
                if(!values.length)return;
                const group=el('div','chips');group.setAttribute('role','group');group.setAttribute('aria-label',label);
                for(const [value,text] of [['',label],...values]){
                    const chip=btn(text,()=>{
                        change(value);persist();
                        for(const b of group.children)b.setAttribute('aria-pressed',String(b===chip));
                        draw();
                    },'chip');
                    chip.dataset.value=value;chip.setAttribute('aria-pressed',String(value===selected));group.append(chip);
                }
                controls.append(group);
            }
            const qualities=['4K','1080p','720p','480p'];
            const languages=[['RU','Русский звук'],['EN','Английский звук']].filter(([v])=>rows.some(r=>r.tags.audio.includes(v)));
            const subtitleChoices=[['any','С субтитрами'],['RU','Русские субтитры'],['EN','Английские субтитры']]
                .filter(([v])=>rows.some(r=>matchesSubtitles(r.tags,v)));
            filters('Любой язык',languages.length>1 || language?languages:[],language,v=>language=v);
            filters('Субтитры не важны',subtitleChoices,subtitles,v=>subtitles=v);
            filters('Любое качество',qualities.filter(q=>rows.some(r=>r.tags.quality===q)).map(q=>[q,q]),quality,v=>quality=v);
            filters('Все студии',[...new Set(rows.flatMap(r=>r.tags.studios))].sort().map(s=>[s,s]),studio,v=>studio=v);
            controls.append(btn('Сбросить фильтры',()=>{
                quality='';studio='';language='';subtitles='';localStorage.removeItem(key || storeKey('releaseFilters'));
                for(const chip of controls.querySelectorAll('[data-value]'))chip.setAttribute('aria-pressed',String(!chip.dataset.value));
                draw();
            },'subtle'));
            sort.onchange=()=>{order=sort.value;draw();};
            function weight(row){
                if(order==='quality')return 4-qualities.indexOf(row.tags.quality || '480p')-(row.tags.quality?0:1);
                if(order==='size'){
                    if(row.release.bytes>0)return row.release.bytes;
                    const size=String(row.release.size).match(/([\d.,]+)\s*([KMGTКМГТ])/i);
                    return size?Number(size[1].replace(',','.'))*1024**(1+'KMGT'.indexOf(size[2].toUpperCase().replace(/[КМГТ]/,c=>'KMGT'['КМГТ'.indexOf(c)]))):0;
                }
                return +row.release.seeds || 0;
            }
            let count,recommended;
            function draw(){
                const passed=rows.filter(r=>(!quality || r.tags.quality===quality) && (!studio || r.tags.studios.includes(studio)) &&
                    matchesLanguage(r.tags,language) && matchesSubtitles(r.tags,subtitles));
                visible=order==='coverage'?orderSeriesReleases(passed):passed.sort((a,b)=>weight(b)-weight(a) || b.release.seeds-a.release.seeds);
                recommended=choosing?null:recommendedRelease(visible);
                list.replaceChildren();count=0;
                if(!visible.length)list.append(el('p','note','Раздач с таким сочетанием нет.'));
                more();
            }
            function more(){
                const old=list.querySelector('[data-more]');if(old)old.remove();
                let first;
                for(const {release:r,tags,unsupported,coverage} of visible.slice(count,count+12)){
                    const b=btn('',()=>{
                        if(choosing)options.pick(r);
                        else if(external && !r.episodes)Cinema.openDefaultTorrent(r.magnet);
                        else localTorrentDialog(item,r,()=>torrentDialog(item,year,hint,false),hint);
                    },'option release-row');
                    const badges=el('span','release-tags');
                    if(coverage?.text){
                        const cover=el('strong','release-tag coverage'+(coverage.complete===true?' complete':''),coverage.text);
                        badges.append(cover);
                    }
                    if(r===recommended)badges.append(el('strong','release-tag','Рекомендуем'));
                    if(unsupported)badges.append(el('strong','release-tag unsupported',unsupported+' не поддерживается'));
                    for(const tag of tags.tags)if(!coverage?.text || !tags.seasons.length || !tags.tags.slice(-tags.seasons.length).includes(tag))badges.append(el('span','release-tag',tag));
                    const parts=r.episodes && !coverage?.text?r.episodes.length+' '+plural(r.episodes.length,'серия','серии','серий')+' по отдельности':r.episodes?'серии по отдельности':'';
                    b.append(badges,el('span','release-stats',[r.tracker,parts,r.size,r.seeds+' '+plural(+r.seeds || 0,'раздаёт','раздают','раздают')].filter(Boolean).join(' · ')),
                        el('small','release-title',r.title));
                    if(choosing && options.current && options.current===r.magnet)b.setAttribute('aria-current','true');
                    list.append(b);if(!first)first=b;
                    count++;
                }
                if(count<visible.length){
                    const b=btn('Показать ещё',more,'chip section');b.dataset.more='';list.append(b);
                }
                if(mode==='tv' && (old || document.activeElement===backButton || !modal.contains(document.activeElement)))focus(first || backButton);
            }
            draw();
        }catch(e){if(list.isConnected){
            info.textContent=e.code==='offline'?errorPhrase(e):'Раздач пока нет: трекеры не ответили. Попробуйте позже.';list.append(btn('Повторить',load));
            if(mode==='tv' && (!modal.contains(document.activeElement) || document.activeElement===backButton))focus(list.firstChild);
        }}
    }
    load();
}

// Series through a torrent, in the viewer's terms: voice-over, then quality; the app picks the release with the
// most episodes, opens the chosen episode inside it and remembers the choice for the next episodes.
const torrentSearches=new Map();
function torrentRows(item,year,season){
    const key=JSON.stringify([item.url,season || 0]);
    if(!torrentSearches.has(key)){
        if(torrentSearches.size>=8)torrentSearches.delete(torrentSearches.keys().next().value);
        const loading=englishTitle(item,year).then(english=>request('torrents',{title:item.title,english,kind:item.kind,year,season}))
            .then(data=>{
                const support=readJson(Cinema.videoSupport(),'{}');
                return {...data,rows:data.items.map(release=>{
                    const tags=parseReleaseTitle(release.title,release.tracker);
                    return {release,tags,unsupported:unsupportedFormat(release.title,tags,support)};
                })};
            });
        loading.catch(()=>torrentSearches.delete(key));
        torrentSearches.set(key,loading);
    }
    return torrentSearches.get(key);
}
function torrentChoice(item){return readJson(localStorage.getItem(storeKey('torrentChoice:'+item.url)),'{}');}
function rememberTorrentChoice(item,choice){localStorage.setItem(storeKey('torrentChoice:'+item.url),JSON.stringify(choice));}
function torrentChoiceLabel(choice){
    return [choice.label,choice.quality===undefined?'':choice.quality || 'качество не указано'].filter(Boolean).join(' · ');
}
const qualityOrder=['4K','1080p','720p','480p',''];
function episodeHeading(item,hint){
    return [item.title,hint.season?'сезон '+hint.season:'',hint.episode?'серия '+hint.episode:''].filter(Boolean).join(' · ');
}
function torrentExtras(item,year,hint,back){
    const extras=el('div','wrap source-extras');
    extras.append(ibtn('torrent','Все раздачи',()=>torrentDialog(item,year,hint),'subtle'),ibtn('back','Назад',back,'subtle'));
    return extras;
}
// Entry from «Через торрент»: reuse the remembered release and voice-over, or ask.
function torrentEpisode(item,year,hint,ask=false){
    const saved=savedTorrent(item), choice=torrentChoice(item);
    if(!ask && saved && hint.episode){
        openRanked(item,year,hint,[{release:saved}],()=>torrentVoices(item,year,hint,choice),true);
        return;
    }
    torrentVoices(item,year,hint,choice,ask);
}
// ask: show the choice even when a remembered voice-over and quality would skip it.
function torrentVoices(item,year,hint,choice={},ask=false){
    beginDialog('torrent-voice','Озвучка');
    const status=el('p','note','Ищу раздачи в JacRed и TorrentGalaxy…'),list=el('div','source-options');
    status.setAttribute('role','status');
    const back=()=>wayBack();
    modal.append(el('p','',episodeHeading(item,hint)),status,list,torrentExtras(item,year,hint,back));
    if(mode==='tv')focus(modal.querySelector('.source-extras button'));
    torrentRows(item,year,hint.season).then(data=>{
        if(!list.isConnected)return;
        const options=voiceOptions(data.rows);
        if(!options.length){
            status.textContent=data.rows.length?'У раздач не указана озвучка. Откройте все раздачи.':'Раздач'+(hint.season?' для сезона '+hint.season:'')+' пока нет.';
            focus(modal.querySelector('.source-extras button'));return;
        }
        const remembered=options.find(option=>option.key===choice.voice);
        // A remembered voice-over and quality skip both questions.
        if(!ask && remembered && choice.quality!==undefined && remembered.rows.some(row=>(row.tags.quality || '')===choice.quality)){
            torrentQuality(item,year,hint,remembered,choice.quality);return;
        }
        if(options.length===1 && !ask){torrentQuality(item,year,hint,options[0]);return;}
        status.textContent=torrentSources(data)+' · найдено раздач: '+data.rows.length;
        if(remembered)options.unshift(...options.splice(options.indexOf(remembered),1));
        // Each voice-over is a row: a letter mark, the name, how many releases, quality badges, and how many share it.
        const rowsFor=filter=>{
            list.replaceChildren();
            for(const option of options.filter(o=>filter==='all' || (filter==='subs')===!!o.subtitles)){
                const b=btn('',()=>torrentQuality(item,year,hint,option),'option voice-row');
                const qualities=qualityOrder.filter(q=>q && option.qualities.has(q));
                const mark=el('span','voice-mark',(option.label || '?').replace(/[^\p{L}\p{N}]/gu,'').slice(0,1).toUpperCase() || '?');
                mark.setAttribute('aria-hidden','true');
                const badges=el('span','voice-badges');
                for(const q of qualities)badges.append(el('span','badge',q));
                if(option.subtitles)badges.append(el('span','badge outline','субтитры'));
                if(option===remembered)badges.append(el('span','badge outline','прошлый выбор'));
                const stat=el('span','voice-seeds',String(option.seeds));stat.prepend(icon('torrent'));
                b.append(mark,el('strong','',option.label),
                    el('span','voice-count',option.rows.length+' '+plural(option.rows.length,'раздача','раздачи','раздач')),badges,stat);
                b.setAttribute('aria-label',[option.label,option.rows.length+' '+plural(option.rows.length,'раздача','раздачи','раздач'),
                    qualities.join(', '),option.subtitles?'есть субтитры':'',option.seeds+' '+plural(option.seeds,'раздаёт','раздают','раздают'),
                    option===remembered?'прошлый выбор':''].filter(Boolean).join(', '));
                if(option===remembered)b.setAttribute('aria-current','true');
                list.append(b);
            }
        };
        const withSubs=options.filter(o=>o.subtitles).length;
        if(withSubs && withSubs<options.length && options.length>3){
            const chips=el('div','chips voice-filter');chips.setAttribute('aria-label','Показать');
            for(const [key,label] of [['all','Все'],['voice','Без субтитров'],['subs','С субтитрами']]){
                const chip=btn(label,()=>{rowsFor(key);for(const c of chips.children)c.setAttribute('aria-pressed',String(c===chip));},'chip');
                chip.setAttribute('aria-pressed',String(key==='all'));chips.append(chip);
            }
            list.before(chips);
        }
        rowsFor('all');
        focus(list.querySelector('button'));
    }).catch(e=>{
        if(!list.isConnected)return;
        status.textContent=e.code==='offline'?errorPhrase(e):'Раздач пока нет: трекеры не ответили. Попробуйте позже.';
        list.append(btn('Повторить',()=>torrentVoices(item,year,hint,choice,ask),'secondary'));
        focus(list.querySelector('button'));
    });
}
function torrentQuality(item,year,hint,voice,quality){
    const groups=qualityOrder.map(q=>({quality:q,rows:voice.rows.filter(row=>(row.tags.quality || '')===q)})).filter(g=>g.rows.length);
    const remembered=quality!==undefined;
    const pick=group=>{
        rememberTorrentChoice(item,{voice:voice.key,label:voice.label,quality:group.quality});
        openRanked(item,year,hint,rankReleases(group.rows,hint.season,hint.episode),null,remembered);
    };
    const chosen=groups.find(group=>group.quality===quality);
    if(chosen){pick(chosen);return;}
    if(groups.length===1){pick(groups[0]);return;}
    beginDialog('torrent-quality','Качество');
    modal.append(el('p','',episodeHeading(item,hint)+' · '+voice.label));
    const list=el('div','source-options');
    const previous=torrentChoice(item);
    for(const group of groups){
        const playable=group.rows.filter(row=>!row.unsupported);
        const b=btn('',()=>pick(group),'option');
        const seeds=Math.max(0,...group.rows.map(row=>Number(row.release.seeds) || 0));
        b.append(el('strong','',group.quality || 'Не указано'),el('span','',[
            previous.voice===voice.key && previous.quality===group.quality?'Прошлый выбор':'',
            group.rows.length+' '+plural(group.rows.length,'раздача','раздачи','раздач'),
            seeds+' '+plural(seeds,'раздаёт','раздают','раздают'),
            playable.length?'':'не поддерживается устройством'].filter(Boolean).join(' · ')));
        list.append(b);
    }
    modal.append(list,torrentExtras(item,year,hint,()=>torrentVoices(item,year,hint)));
    focus(list.querySelector('button'));
}
// Tries the ranked releases in turn and plays the first that holds the episode.
// fallback: what to do when none does (by default, the file list of the best release).
async function openRanked(item,year,hint,rows,fallback,remembered=false){
    beginDialog('torrent-opening',remembered?'Продолжаю раздачу':'Подбираю раздачу');
    const status=el('p','note'),release=el('p','release-title');status.setAttribute('role','status');
    const other=ibtn('source',remembered?'Другая озвучка или раздача':'Выбрать раздачу вручную',
        ()=>remembered?torrentEpisode(item,year,hint,true):torrentDialog(item,year,hint),'secondary');
    modal.append(el('p','',episodeHeading(item,hint)),status,release,other);focus(other);
    const back=()=>torrentEpisode(item,year,hint,true);
    if(!rows.length){
        status.textContent='Раздач с этой серией не нашлось.';release.remove();
        modal.append(torrentExtras(item,year,hint,back));return;
    }
    const external=prefersExternal('torrent');
    for(const {release:r} of rows.slice(0,4)){
        if(!status.isConnected)return;
        status.textContent=hint.episode?'Ищу серию '+hint.episode+' в раздаче…':'Открываю раздачу…';
        release.textContent=r.title;
        if(external && !r.episodes){rememberTorrent(item,r);closeDialog();Cinema.openDefaultTorrent(r.magnet);return;}
        if(!hint.episode){rememberTorrent(item,r);localTorrentDialog(item,r,back,hint);return;}
        try{
            const torrent=r.episodes?groupedTorrent(r):await request('torrentFiles',{magnet:r.magnet,waitMs:30000});
            if(!status.isConnected)return;
            const entries=torrentEpisodeEntries(torrent.files);
            const season=Number(hint.season) || 0, episode=Number(hint.episode);
            const found=entries.filter(row=>row.episode===episode && (!season || row.season===season));
            if(found.length===1){
                rememberTorrent(item,r);
                torrentPickerReturn={url:item.url,hash:torrent.hash,
                    open(){localTorrentDialog(item,r,back,this.hint);}};
                closeDialog();
                launchTorrentEntry(item,torrent,entries,found[0]);
                return;
            }
        }catch(e){
            if(!status.isConnected)return;
            if(e.code==='torrserveUnavailable'){localTorrentDialog(item,r,back,hint);return;}
        }
    }
    if(!status.isConnected)return;
    if(fallback){fallback();return;}
    localTorrentDialog(item,rows[0].release,back,hint);
}

// The picture quality a release title promises, as a short tag for the list: "4K HDR", "1080p".
function releaseQuality(title){
    const resolution=/\b(?:2160p|4k|uhd)\b/i.test(title)?'4K':title.match(/\b(?:1080|720|480)[pi]\b/i)?.[0].toLowerCase() || '';
    return [resolution,/\bhdr(?:10\+?)?\b|dolby ?vision|\bdv\b/i.test(title)?'HDR':''].filter(Boolean).join(' ');
}
function torrentEpisodeEntries(files){
    const collator=new Intl.Collator('ru',{numeric:true});
    return files.slice().sort((a,b)=>collator.compare(a.path,b.path)).map(file=>{
        const path=file.path.split(/[\\/]/),name=path.pop();
        const range=/(?:S\d{1,2}[. _-]*E|\d{1,2}x)\d{1,3}(?:[. _-]*E\d|[. _]*-\d{1,3}(?![a-z0-9]))/i;
        const match=!range.test(name) && name.match(/(?:^|[^a-z0-9])(?:S(\d{1,2})[. _-]*E|(\d{1,2})x)(\d{1,3})(?!\d)/i);
        if(match)return {file,name,season:Number(match[1]||match[2]),episode:Number(match[3])};
        const folder=path.reverse().map(part=>part.match(/^(?:(?:season|s|сезон)[. _-]*(\d{1,2})|(\d{1,2})[. _-]*сезон)(?:$|[. _-])/i)).find(Boolean);
        const episode=!range.test(name) && folder &&
            name.match(/^(?:(?:episode|ep|e|серия)[. _-]*)?(\d{1,3})(?=\.[a-z0-9]+$|[. _-]+[^\d. _-])/i);
        return {file,name,season:episode?Number(folder[1]||folder[2]):null,episode:episode?Number(episode[1]):null};
    });
}
function nextTorrentEntry(entries,current){
    if(current.season===null || current.episode<1)return null;
    const matches=(season,episode)=>entries.filter(row=>row.season===season && row.episode===episode);
    if(matches(current.season,current.episode).length!==1)return null;
    const same=matches(current.season,current.episode+1);
    if(same.length || entries.some(row=>row.season===current.season && row.episode>current.episode))
        return same.length===1?same[0]:null;
    const nextSeason=matches(current.season+1,1);
    return nextSeason.length===1?nextSeason[0]:null;
}

let torrentContinuation=null, torrentPickerReturn=null;
function reopenTorrentFiles(){
    if(torrentPickerReturn)torrentPickerReturn.open();
}
function playNextTorrentEpisode(){
    const pending=torrentContinuation;
    torrentContinuation=null;
    if(pending)launchTorrentEntry(pending.item,pending.torrent,pending.entries,pending.entry);
}
// A season joined from single-episode torrents: every "file" is a separate magnet resolved when it is played.
function groupedTorrent(release){
    let hash=0;
    for(const c of (release.tracker || '')+'|'+(release.uploader || '')+'|'+release.title)hash=(hash*31+c.charCodeAt(0))|0;
    const pad=n=>String(n).padStart(2,'0');
    return {hash:'group-'+(hash>>>0).toString(16),files:release.episodes.map(row=>({
        id:'s'+row.season+'e'+row.episode,path:'S'+pad(row.season)+'E'+pad(row.episode)+'.mkv',bytes:row.bytes || 0,magnet:row.magnet}))};
}
async function launchGroupedEntry(item,torrent,entries,entry){
    beginDialog('torrent-episode','Сезон '+entry.season+' · серия '+entry.episode);
    const status=el('p','note','Подключаю серию…');status.setAttribute('role','status');
    modal.append(status);
    const slow=setTimeout(()=>{if(status.isConnected)status.textContent=slowTorrentPhrase;},8000);
    try{
        const single=await request('torrentFiles',{magnet:entry.file.magnet});
        clearTimeout(slow);
        if(!status.isConnected)return;
        const files=single.files.slice().sort((a,b)=>(b.bytes || 0)-(a.bytes || 0));
        const video=files.find(file=>/\.(?:mkv|mp4|m4v|avi|ts|m2ts|webm|mov)$/i.test(file.path)) || files[0];
        if(!video){status.textContent=errorPhrase({code:'empty'});return;}
        closeDialog();
        const next=item.kind==='Сериал' && nextTorrentEntry(entries,entry);
        playLocalTorrent(item,item.url+'#torrent-'+torrent.hash+'-'+entry.file.id,
            item.title+' · Сезон '+entry.season+' · серия '+entry.episode,single.hash,video.id,
            next?{item,torrent,entries,entry:next}:null,torrent.hash);
    }catch(e){
        if(!status.isConnected)return;
        clearTimeout(slow);
        status.textContent=errorPhrase(e);
        const retry=btn('Повторить',()=>launchGroupedEntry(item,torrent,entries,entry),'primary');
        modal.append(retry);
        if(torrentPickerReturn?.hash===torrent.hash)modal.append(btn('К сериям',reopenTorrentFiles,'subtle'));
        focus(retry);
    }
}
function launchTorrentEntry(item,torrent,entries,entry){
    if(torrentPickerReturn?.url===item.url && torrentPickerReturn.hash===torrent.hash)
        torrentPickerReturn.hint={season:entry.season,episode:entry.episode,fileId:entry.file.id};
    if(entry.file.magnet)return launchGroupedEntry(item,torrent,entries,entry);
    const next=item.kind==='Сериал' && nextTorrentEntry(entries,entry);
    const filename=entry.episode===null?entry.name:'Сезон '+entry.season+' · серия '+entry.episode;
    const page=item.url+'#torrent-'+torrent.hash+'-'+entry.file.id;
    playLocalTorrent(item,page,item.title+' · '+filename,torrent.hash,entry.file.id,
        next?{item,torrent,entries,entry:next}:null);
}

// Shown while the torrent engine is still collecting a torrent's file list from its peers.
const slowTorrentPhrase='Ищу участников раздачи. Если их мало, это займёт до полутора минут…';
function localTorrentDialog(item,release,backToList,hint={}){
    beginDialog('torrent-files',release.title);
    const status=el('p','note','Получаю список файлов раздачи…');
    status.setAttribute('role','status');
    const seasons=el('div','torrent-seasons section');
    const files=el('div','source-options');
    const actions=el('div','wrap source-extras');
    const external=ibtn('external','Открыть в другом приложении',()=>Cinema.openTorrent(release.magnet),'secondary');
    const goBack=ibtn('back','К раздачам',backToList,'subtle');
    actions.append(external,goBack);
    modal.append(status,seasons,files,actions);
    if(mode==='tv')focus(goBack);
    async function load(){
        status.textContent='Получаю список файлов раздачи…';
        files.replaceChildren();
        if(mode==='tv' && !modal.contains(document.activeElement))focus(goBack);
        const slow=setTimeout(()=>{if(status.isConnected && !files.childElementCount)status.textContent=slowTorrentPhrase;},8000);
        try{
            const torrent=release.episodes?groupedTorrent(release):await request('torrentFiles',{magnet:release.magnet});
            clearTimeout(slow);
            if(!files.isConnected)return;
            if(!torrent.files.length){
                status.textContent=errorPhrase({code:'empty'});
                files.replaceChildren(btn('Повторить',load));return;
            }
            const series=item.kind==='Сериал';
            status.textContent=series?'Выберите серию':'Выберите файл';
            const entries=torrentEpisodeEntries(torrent.files);
            const available=[...new Set(entries.map(row=>row.season))].filter(season=>season!==null).sort((a,b)=>a-b);
            if(entries.some(row=>row.season===null))available.push(null);
            const hintedSeason=hint.season===null || hint.season==='' || hint.season===undefined ? hint.season : Number(hint.season);
            const first=available.includes(hintedSeason)?hintedSeason:available[0];
            function render(season){
                let current=null;
                files.replaceChildren();
                for(const entry of entries){
                    if(series && entry.season!==season)continue;
                    const {file,name,episode}=entry;
                    const caption=series && episode!==null?'Серия '+episode:name;
                    const open=btn('',()=>{
                        rememberTorrent(item,release);
                        torrentPickerReturn={url:item.url,hash:torrent.hash,
                            open(){localTorrentDialog(item,release,backToList,this.hint);}};
                        closeDialog();
                        launchTorrentEntry(item,torrent,entries,entry);
                    },'option');
                    open.append(el('strong','',caption));
                    if(!series && file.bytes>0)open.append(el('span','',downloadSize(file.bytes)));
                    const matches=hint.fileId!==undefined?file.id===hint.fileId:
                        episode!==null && entry.season===hintedSeason && episode===Number(hint.episode);
                    if(series && matches && !current){
                        open.setAttribute('aria-current','true');
                        current=open;
                    }
                    files.append(open);
                }
                return current;
            }
            if(series && available.length>1)for(const season of available){
                const chip=btn(season===null?'Файлы':'Сезон '+season,()=>{
                    for(const button of seasons.children)button.setAttribute('aria-pressed',String(button===chip));
                    render(season);
                },'option');
                chip.setAttribute('aria-pressed',String(first===season));
                seasons.append(chip);
            }
            const current=render(first);
            const active=document.activeElement;
            if(mode==='tv' && (active===goBack || active===document.body || active===modal)){
                focus(current || seasons.querySelector('[aria-pressed=true]') || files.querySelector('button'));
            }else if(mode!=='tv' && current){
                requestAnimationFrame(()=>{if(current.isConnected && modal.scrollTop===0)reveal(current);});
            }
        }catch(e){
            clearTimeout(slow);
            if(!files.isConnected)return;
            if(e.code==='torrserveUnavailable'){
                beginDialog('torrent-unavailable','TorrServe не запущен');
                modal.append(el('p','note','«Сеанс» не достучался до TorrServe на этом устройстве. Откройте приложение TorrServe, нажмите «Запустить» и повторите.'));
                if(Cinema.hasTorrServe())modal.append(btn('Открыть TorrServe',()=>Cinema.openTorrServeApp(),'secondary'));
                modal.append(btn('Как установить',()=>Cinema.torrServeProject(),'secondary'));
                modal.append(btn('Смотреть через «Сеанс Торрент»',()=>{Cinema.setExternalTorrServe(false);localTorrentDialog(item,release,backToList,hint);},'secondary'));
                const retry=btn('Повторить',()=>localTorrentDialog(item,release,backToList,hint),'primary');
                modal.append(retry);focus(retry);return;
            }
            status.textContent=errorPhrase(e);
            files.replaceChildren(btn('Повторить',load,'secondary section'));
        }
    }
    load();
}

function playLocalTorrent(item,page,title,hash,index,next=null,pickerHash=hash){
    torrentContinuation=next;
    const source={type:'torrentLocal',label:torrentEngineLabel(),hash,index};
    const canReopen=torrentPickerReturn?.url===item.url && torrentPickerReturn.hash===pickerHash;
    Cinema.play(JSON.stringify(item),JSON.stringify({page,title,players:[source],
        torrentNext:!!next,torrentPicker:canReopen}),0,false);
}
