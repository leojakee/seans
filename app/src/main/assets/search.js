'use strict';
// focusFirstResult: a TV search was just submitted; followFirstResult: keep the first card focused while
// more sites answer and the order changes, until the viewer moves with the arrows.
let searchDraft='', filtersOpen=false, showSiteStatus=false, focusFirstResult=false, followFirstResult=false;
const filterDefaults={kind:'', from:'', to:'', rating:'', genre:'', order:'match', site:''};
let searchFilters=Object.assign({},filterDefaults);

function searchText(value) { return value.toLowerCase().replace(/ё/g,'е').replace(/[«»"“”]/g,'').replace(/\s+/g,' ').trim(); }
function searchKey(item) {
    return item.year ? [searchText(item.title),item.year,item.kind].join('|') : item.url;
}
function filterCount(filters=searchFilters) {
    return Object.keys(filterDefaults).filter(k=>filters[k]!==filterDefaults[k]).length;
}
function yearError() {
    const {from,to}=searchFilters;
    if([from,to].some(y=>y && (!/^\d{4}$/.test(y) || +y<1880 || +y>2199)))return 'Введите год от 1880 до 2199.';
    return from && to && +from>+to ? 'Первый год должен быть раньше последнего или совпадать с ним.' : '';
}
function matchesFilters(item,checkGenre=true) {
    const {kind,from,to,rating,genre}=searchFilters;
    const genres=String(item.genres || '').toLowerCase().split(/[^а-яёa-z-]+/);
    return (!kind || item.kind===kind) && (!from || +item.year>=+from) && (!to || (item.year && +item.year<=+to))
        && (!rating || Number(String(item.score).replace(',','.'))>=Number(rating)) && (!checkGenre || !genre || genres.includes(genre));
}
// Some catalogues only publish genres on detail pages. Read a bounded batch after
// cheaper year, rating and type predicates, then let the viewer request another.
function genreCandidates(session){
    const unique=new Map();
    for(const site of session.sites)for(const item of site.items){
        if(!item.genres && !session.genreDetails.has(item.url) && matchesFilters(item,false))unique.set(item.url,item);
    }
    return [...unique.values()];
}
async function loadGenreBatch(session,candidates){
    if(session.genreBusy)return;
    session.genreBusy=true;
    const batch=candidates.slice(0,12);
    async function worker(){
        while(batch.length && results===session && searchFilters.genre){
            const item=batch.shift();
            try{
                const detail=await request('detail',{url:item.url});
                session.genreDetails.set(item.url,detail.genres || detail.item?.genres || '');
            }catch(_){session.genreDetails.set(item.url,'');}
        }
    }
    try{await Promise.all([worker(),worker(),worker()]);}
    finally{session.genreBusy=false;if(results===session)scheduleSearchRender();}
}
function searchGroups(session) {
    const groups=new Map(), urls=new Set();
    const term=searchText(session.term);
    for(const site of session.sites) {
        site.items.forEach((item,rank)=>{
            if(!item.genres && session.genreDetails?.has(item.url))item={...item,genres:session.genreDetails.get(item.url)};
            if(urls.has(item.url) || !matchesFilters(item))return;
            urls.add(item.url);
            let key=searchKey(item),group=groups.get(key);
            if(group && group.items.some(other=>siteName(other.url)===siteName(item.url))) {
                key=item.url;group=groups.get(key);
            }
            if(!group){
                const title=searchText(item.title);
                const relevance=!term || title===term ? 0 : title.startsWith(term) ? 1 : title.includes(term) ? 2 : 3;
                group={key,items:[],relevance,rank,index:groups.size};groups.set(key,group);
            }
            group.items.push(item);group.rank=Math.min(group.rank,rank);
        });
    }
    const sorted=Array.from(groups.values()).sort((a,b)=>{
        const x=a.items[0],y=b.items[0];
        let diff=0;
        if(searchFilters.order==='score')diff=(+y.score || 0)-(+x.score || 0);
        if(searchFilters.order==='new')diff=(+y.year || 0)-(+x.year || 0);
        if(searchFilters.order==='old')diff=(+x.year || Infinity)-(+y.year || Infinity);
        return diff || a.relevance-b.relevance || a.rank-b.rank || a.index-b.index;
    });
    // Results already on screen keep their place while other sites answer; new ones go to the end.
    // A different order or filter starts a fresh layout.
    const layout=JSON.stringify([searchFilters.order,searchFilters.kind,searchFilters.from,searchFilters.to,searchFilters.rating,searchFilters.genre,searchFilters.site]);
    if(session.layout!==layout){session.layout=layout;session.positions=new Map();}
    const positions=session.positions;
    for(const group of sorted)if(!positions.has(group.key))positions.set(group.key,positions.size);
    return sorted.sort((a,b)=>positions.get(a.key)-positions.get(b.key));
}
function openGroup(group,cardButton) {
    if(group.items.length>1 && group.items[0].kind==='Сериал')linkSeries(group.items);
    const preferred=localStorage.getItem('preferredSite');
    const item=group.items.find(i=>new URL(i.url).origin===preferred) ||
        group.items.find(i=>new URL(i.url).origin==='https://rukino.ru') || group.items[0];
    openItem(item,item.openPage || item.url,cardButton);
}
function nextPage(site) {
    return site.pages.find(page=>!searchFilters.kind || !page.kind || page.kind===searchFilters.kind);
}
function kinopoiskPath(value) {
    const match=value.match(/^https?:\/\/(?:www\.)?kinopoisk\.ru\/(series|film)\/(\d+)\/?(?:[?#].*)?$/i);
    return match ? '/'+(match[1].toLowerCase()==='series'?'series':'movie')+'/'+match[2] : '';
}
async function readSearchPage(session,site,page) {
    if(site.busy)return;
    site.busy=true;site.error='';site.retry=page;scheduleSearchRender();
    try {
        const data=session.direct ? await request('detail',{url:session.direct}).then(d=>{
            if(!d.item)throw Error('Ссылка не ведёт на карточку');
            return {root:site.site,items:[Object.assign({},d.item,{openPage:d.page})],categories:{}};
        }) : session.kinopoisk ? await request('kinopoisk',{path:session.kinopoisk}) :
            !session.term && !page && home && home.root===site.site ? home :
            !page && session.term ? await titlesAt(site.site,session.term) :
            await request('list',{mirror:page ? site.resolved : site.site,page:page ? page.url : '',query:session.term});
        if(results!==session)return;
        site.resolved=data.root;
        const known=new Set(site.items.map(item=>item.url));
        for(const item of data.items)if(!known.has(item.url)){known.add(item.url);site.items.push(item);}
        if(page)site.pages=site.pages.filter(p=>p.url!==page.url);
        function enqueue(url,kind) {
            if(url && !site.visited.has(url)){site.visited.add(url);site.pages.push({url,kind});}
        }
        if(!session.term && !page) {
            enqueue(data.categories['Фильмы'],'Фильм');enqueue(data.categories['Сериалы'],'Сериал');
        }
        enqueue(data.next,page ? page.kind : '');
        site.succeeded=true;
    }catch(e){if(results===session)site.error=e.message;}
    finally{site.busy=false;if(results===session)scheduleSearchRender();}
}
function catalogLink(value) {
    let u;try{u=new URL(value);}catch(_){return '';}
    if(u.protocol!=='https:' || u.username || u.password || u.port)return '';
    const sites={'lordfilmy-2026.com':'gg.maxfilm3.link','gg.maxfilm3.link':'gg.maxfilm3.link','www.lordtvserials.ru':'www.lordtvserials.ru','w1.zona.im':'w1.zona.im'};
    const host=sites[u.hostname];
    if(!host || u.pathname==='/')return '';
    const episode=host==='gg.maxfilm3.link' && /^#episode-\d+$/.test(u.hash)?u.hash:'';
    return 'https://'+host+u.pathname+episode;
}
function startSearch(raw,forceExact=false) {
    if(yearError()){renderSearchResults();return;}
    query=raw.trim();searchDraft=query;
    const kinopoisk=kinopoiskPath(query), direct=catalogLink(query);
    if(query && !kinopoisk && !direct){
        const recent=recentQueries();
        saveLocal(storeKey('recentSearches'),JSON.stringify([query,...recent.filter(q=>q!==query)].slice(0,5)));
    }
    let sites=kinopoisk && forceExact ? ['https://rukino.ru'] : searchFilters.site ? [searchFilters.site] : searchSites();
    if(kinopoisk)sites=sites.filter(site=>site==='https://rukino.ru');
    if(direct)sites=[new URL(direct).origin];
    const session={term:query,kinopoisk,direct,genreDetails:new Map(),genreKey:'',genreBusy:false,sites:sites.map(site=>({site,resolved:site,items:[],pages:[],visited:new Set(),
        busy:false,succeeded:false,error:'',retry:null}))};
    results=session;
    const input=$('title-query');if(input)input.blur();
    const suggestions=root.querySelector('.search-suggestions');if(suggestions)suggestions.hidden=true;
    focusFirstResult=mode==='tv';
    if(!sites.length)renderSearchResults();
    for(const site of session.sites)readSearchPage(session,site,null);
    searchAnime(session);
}
let pendingSearchRender=0;
function scheduleSearchRender(){
    const narrowed=searchFilters.kind || searchFilters.from || searchFilters.to || searchFilters.rating || searchFilters.genre;
    if(narrowed && results?.batchPainted && results.sites.some(s=>s.busy))return;
    if(pendingSearchRender)return;
    pendingSearchRender=requestAnimationFrame(()=>{
        pendingSearchRender=0;
        if(results)results.batchPainted=results.sites.some(s=>s.busy);
        renderSearchResults();
    });
}
function renderSearchResults() {
    const out=$('search-results');
    if(!out || tab!=='search' || currentItem)return;
    const previous=out.contains(document.activeElement) ? document.activeElement.dataset.focusId : '';
    out.replaceChildren();
    const invalid=yearError();if(invalid){out.append(el('p','note',invalid));return;}
    if(!results){
        if(!recentQueries().length)out.append(el('p','note','Введите название или выберите фильтры и нажмите «Найти».'));
        return;
    }
    const session=results, sources=el('div','search-sites');
    if(session.kinopoisk && !session.sites.length){
        out.append(note('Поиск по ссылке Кинопоиска доступен на Rukino','Этот каталог выключен или выбран другой сайт.',()=>{
            searchFilters.site='';showSearch();startSearch(query,true);
        },'Искать на Rukino'));return;
    }
    const waiting=session.sites.filter(s=>s.busy).length;
    for(const site of session.sites) {
        const host=siteName(site.resolved);
        if(site.error){
            const retry=btn(host+' · Повторить',()=>readSearchPage(session,site,site.retry),'chip');
            retry.title=site.error;retry.setAttribute('aria-label',host+'. '+site.error+' Повторить');retry.dataset.focusId='retry:'+site.site;sources.append(retry);
        }else sources.append(el('span','site-state',host+' · '+(site.busy?'ищу…':site.items.length)));
    }
    const narrowed=!!(searchFilters.kind || searchFilters.from || searchFilters.to || searchFilters.rating || searchFilters.genre);
    const candidates=searchFilters.genre && !waiting?genreCandidates(session):[];
    const genreKey=JSON.stringify([searchFilters.genre,searchFilters.kind,searchFilters.from,searchFilters.to,searchFilters.rating]);
    if(candidates.length && !session.genreBusy && session.genreKey!==genreKey){
        session.genreKey=genreKey;loadGenreBatch(session,candidates);
    }
    const groups=searchGroups(session);
    const animeRow=animeSearchShelf(session);
    const heading=el('div','bar');
    heading.append(el('h2','',session.term?'Результаты':'Подборка из каталогов'),
        el('span','note','Найдено: '+(groups.length+(animeRow?animeRow.querySelectorAll('.card').length:0))));
    const status=btn('Источники · '+(session.sites.length-waiting)+' из '+session.sites.length,()=>{
        showSiteStatus=!showSiteStatus;sources.hidden=!showSiteStatus;status.setAttribute('aria-expanded',String(showSiteStatus));
    },'chip');
    status.dataset.focusId='site-status';status.setAttribute('aria-expanded',String(showSiteStatus));
    sources.hidden=!showSiteStatus;heading.append(status);out.append(heading,sources);
    if(session.sites.some(site=>site.error && site.site===mirror))out.append(btn('Найти рабочие зеркала',()=>catalogSettings(true),'secondary'));
    if(animeRow)out.append(animeRow);
    if(groups.length) {
        out.append(posterGrid(groups.map(group=>{
            const item=group.items[0],siteLabel=group.items.length>1?'Сайтов: '+group.items.length:siteName(item.url);
            return {item,meta:meta(item)+' · '+siteLabel,focusId:group.key,open:button=>openGroup(group,button)};
        })));
    }else if(waiting || session.genreBusy){
        out.append(skeleton(1,{list:true}));
    }else if(candidates.length || session.sites.some(s=>!s.error && nextPage(s))){
        out.append(el('p','note','На загруженных страницах совпадений нет.'));
    }else{
        const failed=session.sites.every(s=>s.error && !s.succeeded);
        failure({code:failed?'unavailable':'empty'},()=>startSearch(session.term),out);
    }
    if(searchFilters.genre && session.genreBusy)out.append(el('p','note','Проверяю жанры…'));
    if(candidates.length && !session.genreBusy){
        const check=btn('Проверить ещё жанры',()=>{loadGenreBatch(session,candidates);scheduleSearchRender();},'secondary more');
        check.dataset.focusId='genre-more';out.append(check);
    }
    if(session.sites.some(s=>!s.error && nextPage(s))){
        const more=btn('Показать ещё',()=>{
            session.sites.filter(s=>!s.error && !s.busy && nextPage(s)).forEach(s=>readSearchPage(session,s,nextPage(s)));
        },'secondary more');
        more.disabled=!!(searchFilters.genre && session.genreBusy) || session.sites.every(s=>s.busy || s.error || !nextPage(s));more.dataset.focusId='more';out.append(more);
        // Load the next pages by themselves once the end of the list comes into view.
        if(!narrowed)autoLoad(more,async()=>{if(!more.disabled)more.click();});
    }
    if((focusFirstResult || followFirstResult) && groups.length){
        // On a TV the search field gives up focus on submit: land on the first result instead of nowhere.
        focusFirstResult=false;followFirstResult=true;focus(out.querySelector('.card'));
    }else if(previous){
        const match=[...out.querySelectorAll('[data-focus-id]')].find(b=>b.dataset.focusId===previous && !b.disabled);
        const target=match || out.querySelector('.card') || $('search-filter-toggle');
        target.focus({preventScroll:true});if(mode==='tv')reveal(target);
    }
}
// Speech recognised by the system (remote microphone or phone): search for it right away.
function voiceResult(text){
    text=String(text || '').trim();if(!text)return;
    if(tab!=='search' || currentItem)navigate('search');
    searchDraft=text;const input=$('title-query');if(input)input.value=text;
    startSearch(text);
}
function recentQueries(){
    return readJson(localStorage.getItem(storeKey('recentSearches')),'[]');
}
let cachedSuggestions={value:'',items:[]};
function searchSuggestions(panel,input){
    let timer=0, serial=0;
    function draw(rows=[],restore=false){
        const raw=input.value.trim(), prefix=searchText(raw);
        const previous=panel.contains(document.activeElement)?document.activeElement.dataset.suggestion:'';
        panel.replaceChildren();
        const history=recentQueries().filter(value=>!prefix || searchText(value).includes(prefix));
        if(history.length)panel.append(el('h3','','Недавние запросы'));
        for(const term of history){
            const line=el('div','suggestion-row');
            const use=btn(term,()=>{input.value=term;startSearch(term);},'option');
            use.dataset.suggestion='term:'+term;
            const remove=ibtn('close','',()=>{
                saveLocal(storeKey('recentSearches'),JSON.stringify(recentQueries().filter(q=>q!==term)));
                draw(rows,true);renderSearchResults();
            },'plain','Удалить запрос «'+term+'»');
            remove.dataset.suggestion='remove:'+term;
            line.append(use,remove);panel.append(line);
        }
        if(rows.length)panel.append(el('h3','','Подсказки TMDB'));
        for(const item of rows){
            const row=btn('',()=>{
                openItem(item,item.url,row);
            },'option');
            row.dataset.suggestion=item.url;
            row.append(el('strong','',item.title),el('span','',meta(item)));panel.append(row);
        }
        panel.hidden=!panel.children.length;
        if(previous || restore)focus([...panel.querySelectorAll('button')].find(b=>b.dataset.suggestion===previous) ||
            panel.querySelector('button') || input);
    }
    return function update(){
        clearTimeout(timer);
        const current=++serial, value=input.value.trim();
        if(results && value===query){panel.hidden=true;panel.replaceChildren();return;}
        if(cachedSuggestions.value===value){draw(cachedSuggestions.items);return;}
        draw();
        if(value.length<2 || value.length>100 || /:\/\//.test(value) || !tmdbAvailable())return;
        timer=setTimeout(()=>request('tmdbSearch',{query:value}).then(data=>{
            if(current===serial && panel.isConnected && (!results || value!==query)){
                cachedSuggestions={value,items:data.items || []};draw(cachedSuggestions.items);
            }
        }).catch(()=>{}),250);
    };
}
function remoteInput(input){
    if(mode!=='tv')return;
    input.readOnly=true;
    const activate=()=>{
        if(!input.readOnly)return;
        input.blur();input.readOnly=false;input.focus();
    };
    input.addEventListener('click',activate);
    input.addEventListener('blur',()=>{input.readOnly=true;});
    input.addEventListener('keydown',e=>{
        if(e.key==='Enter' && input.readOnly){e.preventDefault();e.stopImmediatePropagation();activate();}
    });
}
const searchKinds=[['','Все'],['Фильм','Фильмы'],['Сериал','Сериалы']];
let voiceSearchAvailable=false;

function showSearch() {
    root.replaceChildren(pageHeader('Поиск'));
    const queryInput=el('input','address');queryInput.type='search';queryInput.id='title-query';
    queryInput.placeholder='Название или ссылка';queryInput.setAttribute('aria-label','Название или ссылка');
    queryInput.value=searchDraft;queryInput.autocomplete='off';queryInput.enterKeyHint='search';
    remoteInput(queryInput);
    const suggestions=el('section','search-suggestions');
    suggestions.setAttribute('aria-label','Подсказки поиска');
    queryInput.addEventListener('keydown',event=>{
        const first=suggestions.querySelector('button');
        if(mode==='tv' && queryInput.readOnly && event.key==='ArrowDown' && first && !suggestions.hidden){
            event.preventDefault();event.stopPropagation();focus(first);
        }
    });
    suggestions.addEventListener('keydown',event=>{
        if(mode==='tv' && event.key==='ArrowUp' && event.target===suggestions.querySelector('button')){
            event.preventDefault();event.stopPropagation();focus(queryInput);
        }
    });
    const updateSuggestions=searchSuggestions(suggestions,queryInput);
    queryInput.oninput=()=>{searchDraft=queryInput.value;updateSuggestions();};
    const form=el('form','search-form');
    const submit=ibtn('search','Найти',null,'primary');submit.type='submit';
    form.append(queryInput);
    const voice=ibtn('mic','',()=>Cinema.voiceSearch(),'voice-button','Голосовой поиск');
    voice.hidden=!voiceSearchAvailable;form.append(voice);
    form.append(submit);
    form.onsubmit=event=>{event.preventDefault();startSearch(queryInput.value);updateSuggestions();};
    const panel=el('div','search-filters');panel.id='search-filters';
    const toggle=ibtn('quality','Фильтры',()=>{filtersOpen=!filtersOpen;updateToggle();},'chip');
    toggle.id='search-filter-toggle';toggle.setAttribute('aria-controls',panel.id);
    function updateToggle(){
        if(filtersOpen && !panel.childElementCount)buildFilterPanel();
        const count=filterCount();
        toggle.lastChild.textContent='Фильтры'+(count?' · '+count:'');
        toggle.setAttribute('aria-label',count?'Фильтры, выбрано '+count:'Фильтры');
        toggle.setAttribute('aria-expanded',String(filtersOpen));panel.hidden=!filtersOpen;
    }
    function buildFilterPanel(){
        // Phone: the panel is a bottom sheet with its own title and a «Сбросить / Готово» pair at the bottom.
        if(mode!=='tv')panel.append(el('h2','filters-title','Фильтры'));
        const lastYear=new Date().getFullYear()+1;
        const years=[['','Любой'],...Array.from({length:lastYear-1879},(_,i)=>[String(lastYear-i),String(lastYear-i)])];
        const genres='Боевик Детектив Драма Комедия Мелодрама Триллер Ужасы Фантастика Фэнтези Приключения Криминал Документальный Семейный Мультфильм История Биография Военный Спорт'.split(' ');
        const fields=[
            {key:'kind',label:'Тип',choices:searchKinds},
            {key:'from',label:'Год от',choices:years},{key:'to',label:'Год до',choices:years},
            {key:'genre',label:'Жанр',choices:[['','Любой'],...genres.map(g=>[g.toLowerCase(),g])]},
            {key:'rating',label:'Рейтинг от',choices:[['','Любой'],['5','5'],['6','6'],['7','7'],['8','8'],['9','9']]},
            {key:'order',label:'Порядок',choices:[['match','По совпадению'],['score','По рейтингу'],['new','Сначала новые'],['old','Сначала старые']]},
            {key:'site',label:'Где искать',choices:[['','Все сайты'],...searchSites().map(url=>[url,sourceName(url)])]}
        ];
        for(const {key,label,choices} of fields){
            const field=el('label','filter-field');
            const control=el(choices?'select':'input');control.dataset.filter=key;
            if(choices){
                for(const [value,text] of choices){
                    const option=el('option','',text);option.value=value;control.append(option);
                }
            }else{
                control.inputMode='numeric';control.maxLength=4;control.placeholder='Любой';remoteInput(control);
            }
            control.value=searchFilters[key];
            control[choices?'onchange':'oninput']=()=>{
                searchFilters[key]=control.value.trim();updateToggle();
                if(key==='kind')for(const chip of root.querySelectorAll('.search-quick button'))
                    chip.setAttribute('aria-pressed',String(chip.dataset.kind===control.value));
                if(key==='site' && results)startSearch(query);else renderSearchResults();
            };
            field.append(el('span','',label),control);panel.append(field);
        }
        const reset=()=>{
            const scoped=!!searchFilters.site;searchFilters={...filterDefaults};
            showSearch();if(scoped && results)startSearch(query);focus($('search-filter-toggle'));
        };
        if(mode==='tv'){panel.append(btn('Сбросить фильтры',reset,'subtle'));return;}
        const actions=el('div','filters-actions');
        actions.append(btn('Сбросить',()=>{filtersOpen=false;reset();},'secondary'),
            btn('Готово',()=>{filtersOpen=false;updateToggle();focus(toggle);},'primary'));
        panel.append(actions);
    }
    updateToggle();
    const out=el('section');out.id='search-results';
    root.append(form,suggestions,toggle,panel);updateSuggestions();
    if(mode!=='tv'){
        const quick=el('div','chips search-quick');
        quick.setAttribute('aria-label','Тип результатов');
        for(const [value,label] of searchKinds){
            const chip=btn(label,()=>{
                searchFilters.kind=value;
                showSearch();
                focus(root.querySelector('.search-quick [aria-pressed=true]'));
            },'chip');
            chip.dataset.kind=value;
            chip.setAttribute('aria-pressed',String(searchFilters.kind===value));
            quick.append(chip);
        }
        root.append(quick);
    }
    root.append(out);renderSearchResults();
}
