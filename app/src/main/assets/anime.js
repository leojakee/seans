'use strict';
// «Аниме»: the AniLibria catalogue with its own Russian voice-over. Titles open on the usual title page;
// an episode plays at once in «Сеанс Видео» (no choice of sites or releases: the team has one voice-over).
const animeSorts=[['FRESH_AT_DESC','Новые серии'],['RATING_DESC','Популярное'],['YEAR_DESC','Новинки']];
const animeFeeds=new Map();
function animeSort(){
    const saved=localStorage.getItem('animeSort');
    return animeSorts.some(([value])=>value===saved)?saved:animeSorts[0][0];
}
function animeFeed(sort){
    let feed=animeFeeds.get(sort);
    if(!feed){feed={sort,items:[],keys:new Set(),next:1,busy:null,error:null};animeFeeds.set(sort,feed);}
    return feed;
}
// The next catalogue page; titles already shown keep their place and new ones go to the end.
function animeMore(feed){
    if(feed.busy || !feed.next)return feed.busy || Promise.resolve();
    feed.error=null;
    feed.busy=request('anime',{sort:feed.sort,page:feed.next}).then(data=>{
        for(const item of data.items || [])if(!feed.keys.has(item.url)){feed.keys.add(item.url);feed.items.push(item);}
        feed.next=Number(data.next) || 0;
    }).catch(error=>{feed.error=error;}).finally(()=>{feed.busy=null;});
    return feed.busy;
}
function animeMeta(item){
    return [item.genres || 'Аниме',item.year].filter(Boolean).join('  ·  ');
}
function animeEntries(items){
    return items.map(item=>({item,meta:animeMeta(item),open:button=>openItem(item,item.url,button)}));
}
function showAnime(token){
    const sort=animeSort(), feed=animeFeed(sort);
    const head=el('div','feed-head');
    head.append(el('h1','page-title','Аниме'),el('span','note feed-state','AniLibria · русская озвучка'));
    const sorts=el('div','chips anime-sorts');sorts.setAttribute('aria-label','Порядок');
    for(const [value,label] of animeSorts){
        const chip=btn(label,()=>{
            if(value===animeSort())return;
            saveLocal('animeSort',value);showHome();
            if(mode==='tv')setTimeout(()=>focus(root.querySelector('.anime-sorts [aria-pressed=true]')),60);
        },'chip');
        chip.setAttribute('aria-pressed',String(value===sort));
        sorts.append(chip);
    }
    const host=posterGrid([],feed.items.length?0:8);
    const marker=el('div','feed-marker');
    root.append(head,sorts,host,marker);
    function render(){
        if(token!==version || !host.isConnected)return;
        updatePosterGrid(host,animeEntries(feed.items),feed.busy && !feed.items.length?8:0);
        marker.replaceChildren();
        if(feed.error){
            failure(feed.error,()=>{animeMore(feed).then(render);render();},marker);
        }else if(!feed.next){
            marker.textContent=feed.items.length?'Это всё, что есть на AniLibria.':'AniLibria ничего не вернула.';
        }
        settleFocus();
    }
    render();
    const load=()=>animeMore(feed).then(render);
    if(!feed.items.length)load();
    autoLoad(marker,()=>feed.error || !feed.next?Promise.resolve():load());
}
// Home screen row: the freshest episodes, «Ещё» opens the section.
function animeShelf(){
    const feed=animeFeed('FRESH_AT_DESC');
    const host=posterGrid([],feed.items.length?0:8,true);
    const block=shelf('Аниме · новые серии',host,'Аниме');
    const fill=()=>{
        if(!host.isConnected)return;
        updatePosterGrid(host,animeEntries(feed.items.slice(0,24)));
        block.hidden=!feed.items.length;
        settleFocus();
    };
    if(feed.items.length)fill();
    else if('IntersectionObserver' in window){
        const observer=new IntersectionObserver(entries=>{
            if(!block.isConnected){observer.disconnect();return;}
            if(entries.some(entry=>entry.isIntersecting)){observer.disconnect();animeMore(feed).then(fill);}
        },{rootMargin:'0px 0px 96px 0px'});
        observer.observe(block);
    }else animeMore(feed).then(fill);
    return block;
}
// Search: AniLibria titles for the query, shown in their own group above the catalogue results.
function searchAnime(session){
    if(!session.term || session.kinopoisk || session.direct)return;
    session.anime=[];
    request('anime',{query:session.term}).then(data=>{
        if(results!==session)return;
        session.anime=data.items || [];
        scheduleSearchRender();
    }).catch(()=>{});
}
function animeSearchShelf(session){
    const items=(session.anime || []).filter(item=>matchesFilters({...item,kind:searchFilters.kind?'Аниме':item.kind},false) &&
        (!searchFilters.kind || searchFilters.kind==='Аниме'));
    if(!items.length)return null;
    // Same layout as the catalogue results below it: a list on the phone, posters on the TV.
    const block=el('section','anime-results');
    block.append(el('h3','section','Аниме · AniLibria'),posterGrid(animeEntries(items).map(entry=>({...entry,focusId:'anime:'+entry.item.url}))));
    return block;
}
function isAnime(item){return item?.kind==='Аниме';}
function playAnime(external=false){
    const item=currentItem, d=detail;
    if(!item || !d || !d.players?.length)return;
    Cinema.play(JSON.stringify(item),JSON.stringify({page:d.page,title:d.title,players:d.players,animeNext:!!d.animeNext,anime:true,seriesPrev:hasPrevEpisode(),
        saveOffline:consumeSave() && !external}),selected,external);
}
// Under the facts of an ongoing title: when the next episodes come out.
function animeNote(d){
    if(d.blocked)return el('p','section note',d.blocked);
    const parts=[];
    if(d.ongoing)parts.push(d.publishDay?'Онгоинг · новые серии: '+d.publishDay.toLowerCase():'Онгоинг');
    if(d.episodesTotal && d.episodes?.length<d.episodesTotal)parts.push('Вышло '+d.episodes.length+' из '+d.episodesTotal+' серий');
    if(d.age)parts.push(d.age);
    return parts.length?el('p','section note anime-note',parts.join(' · ')):null;
}
