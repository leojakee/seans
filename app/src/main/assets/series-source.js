'use strict';

// A series is watched from one source the viewer picks once: a website or a torrent release.
// The series page then lists the seasons and episodes that source really has.
function seriesSource(item){
    if(!item || item.kind!=='Сериал')return null;
    const saved=readJson(localStorage.getItem(storeKey('seriesSource:'+item.url)),'null');
    if(saved?.type==='torrent' && (saved.release?.magnet || Array.isArray(saved.release?.episodes)))return saved;
    if(saved?.type==='site' && /^https:\/\//.test(saved.url || ''))return saved;
    return null;
}
function setSeriesSource(item,source){saveLocal(storeKey('seriesSource:'+item.url),JSON.stringify(source));}
// Nothing is shown until the viewer presses «Смотреть» and picks a source, even on a website's own page.
function effectiveSeriesSource(item){return seriesSource(item);}
function releaseLabel(release){
    const tags=parseReleaseTitle(release.title,release.tracker);
    return [tags.quality,tags.studios[0] || tags.voice[0] || (tags.audio.includes('EN') && !tags.audio.includes('RU')?'Оригинал':'')]
        .filter(Boolean).join(' · ') || release.tracker || 'Раздача';
}
function sourceLabel(source){return source.type==='torrent'?'Торрент · '+source.label:source.label;}

// Episodes per season from the guide: TVmaze air dates, or the TMDB season list when TVmaze does not know the show.
const episodeGuides=new Map();
function episodeGuide(item,year=item.year || ''){
    const counts=detail?.seasonCounts;
    if(!episodeGuides.has(item.url)){
        if(episodeGuides.size>=30)episodeGuides.delete(episodeGuides.keys().next().value);
        const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
        const lookup=scheduleFor(item,year).catch(()=>({})).then(data=>{
            const seasons=guideSeasons(data.episodes,today);
            if(Object.keys(seasons).length || !Array.isArray(counts))return seasons;
            const fallback={};
            for(const row of counts)if(row.season>0 && row.episodes>0)fallback[row.season]={total:row.episodes,aired:row.episodes};
            return fallback;
        });
        episodeGuides.set(item.url,lookup);
    }
    return episodeGuides.get(item.url);
}

// «Смотреть» on a series: where to watch it from.
// auto: pressed «Смотреть». When the card's quiet lookup found the series only on websites or only in torrents,
// that way opens at once; «Назад» from it shows this choice as usual.
function seriesSourceDialog(auto){
    const item=currentItem;if(!item)return;
    const year=item.year || detail?.year || '';
    const current=effectiveSeriesSource(item);
    if(torrentOnly()){seriesTorrentPicker(item,year,closeDialog);return;}
    const state=availabilityFor(item);
    if(auto===true){
        const only=onlyWay(state,item);
        if(only==='sites'){seriesSiteDialog(item,year,'Раздач с этим сериалом не нашлось, поэтому сразу сайты.');return;}
        if(only==='torrent'){seriesTorrentPicker(item,year,()=>seriesSourceDialog(),'На сайтах сериал не нашёлся, поэтому сразу раздачи.');return;}
    }
    beginDialog('series-source','Откуда смотреть');
    modal.append(el('p','note',item.title));
    function row(name,title,text,fn,active){
        const b=btn('',fn,'option way');const info=el('span','',text);b.append(icon(name),el('strong','',title),info);
        if(active)b.setAttribute('aria-current','true');
        modal.append(b);return {button:b,info};
    }
    const siteFallback=current?.type==='site'?'Сейчас: '+current.label:'Онлайн-плееры, серии с выбранного сайта';
    const torrentFallback=current?.type==='torrent'?'Сейчас: '+current.label:'Раздачи с трекеров, серии из выбранной раздачи';
    const siteRow=row('source','С сайта',siteFallback,()=>seriesSiteDialog(item,year),current?.type==='site');
    const torrentRow=row('torrent','Через торрент',torrentFallback,()=>seriesTorrentPicker(item,year,()=>seriesSourceDialog()),current?.type==='torrent');
    modal.append(el('p','note','У каждого источника видно, сколько серий из вышедших в нём есть. Полные — первыми.'));
    const showAvailability=()=>{
        const st=availabilityFor(item);
        if(!siteRow.button.isConnected){stop();return;}
        if(!st)return;
        siteRow.info.textContent=current?.type==='site'?siteFallback:availabilityText(st,'sites',siteFallback,item);
        torrentRow.info.textContent=current?.type==='torrent'?torrentFallback:availabilityText(st,'torrent',torrentFallback,item);
        siteRow.button.dataset.found=String(st.sites.count>0);
        torrentRow.button.dataset.found=String(st.torrents.count>0);
    };
    const stop=watchAvailability(item,showAvailability);
    const only=onlyWay(state,item);
    focus(modal.querySelector('[aria-current=true]') || (only==='torrent'?torrentRow.button:modal.querySelector('.option')));
}
function seriesTorrentPicker(item,year,back,note=''){
    torrentDialog(item,year,{},false,{back,note,current:seriesSource(item)?.release?.magnet,pick:release=>{
        const kept={title:release.title,magnet:release.magnet,tracker:release.tracker,size:release.size,seeds:release.seeds,
            ...(release.episodes?{episodes:release.episodes,uploader:release.uploader}:{})};
        setSeriesSource(item,{type:'torrent',label:releaseLabel(release),release:kept});
        rememberTorrent(item,release);
        rememberWay(item,'torrent',releaseLabel(release));
        closeDialog();
        reloadSeriesPage(item);
    }});
}
function chooseSiteSource(item,candidate){
    const label=sourceName(candidate.url);
    setSeriesSource(item,{type:'site',url:candidate.url,label});
    const id=kinopoiskId(candidate,null);
    if(candidate.url!==item.url)linkSeries([item,candidate],id || undefined);
    closeDialog();
    reloadSeriesPage(item);
}
// Show the series page again with the parts of the newly chosen source.
function reloadSeriesPage(item){
    if(currentItem!==item || !detail)return;
    const source=effectiveSeriesSource(item);
    // The card's own website: load its seasons again, they were hidden until the choice.
    if(source?.type==='site' && source.url===item.url){openItem(item,item.url,titleButton);return;}
    const origin=detail.seriesCatalogBase || (tmdbTitle(item.url)?'':item.url);
    if(source?.type!=='site' || source.url!==origin){
        seasons=[];episodes=[];sectionPage='';activeEpisode='';delete detail.seriesCatalogBase;
    }
    showDetail(true);
}
// The websites that have this series, each with the share of announced episodes it carries; complete ones first.
function seriesSiteDialog(item,year,note=''){
    beginDialog('series-sites','Сайты');
    if(note)modal.append(el('p','note',note));
    const tmdb=tmdbTitle(item.url);
    const status=el('p','note'),list=el('div','source-options');status.setAttribute('role','status');
    const back=ibtn('back','Назад',()=>seriesSourceDialog(),'subtle');
    const extras=el('div','wrap source-extras');extras.append(back);
    modal.append(el('p','',item.title),status,list,extras);
    const current=effectiveSeriesSource(item);
    const guide=episodeGuide(item,year).catch(()=>({}));
    const sites=new Set(), rows=[];
    function sort(){
        const focused=document.activeElement;
        rows.sort((a,b)=>b.score-a.score || a.order-b.order);
        for(const row of rows)list.append(row.button);
        if(focused && list.contains(focused))focused.focus({preventScroll:true});
    }
    async function count(row,candidate){
        try{
            const show=await getDetail(candidate.url);
            let section=show,seasonNumber=0;
            const last=show.seasons[show.seasons.length-1];
            if(last){
                seasonNumber=Math.max(...show.seasons.map(partNumber));
                const latest=show.seasons.find(s=>partNumber(s)===seasonNumber) || last;
                if(show.activeSeason!==latest.url)section=await getDetail(latest.url);
            }else seasonNumber=Math.max(0,...show.episodes.map(ep=>Number(ep.season) || 0)) || (show.episodes.length?1:0);
            const have=section.episodes.filter(ep=>!ep.season || !seasonNumber || Number(ep.season)===seasonNumber).length;
            const g=await guide;
            if(!row.button.isConnected)return;
            if(!have && !show.seasons.length){row.info.textContent='Серии не найдены';row.score=-1;sort();return;}
            const known=Object.keys(g).map(Number);
            // Count each season once: a site may list a season per voice-over or name it oddly.
            const siteSeasons=new Set(show.seasons.map(partNumber).filter(n=>n>0)).size || show.seasons.length;
            let totalSeasons=known.length?Math.max(...known):0;
            // A site with more seasons than the guide means the guide matched another show: do not compare with it.
            const trusted=!totalSeasons || (siteSeasons<=totalSeasons && seasonNumber<=totalSeasons);
            if(!trusted)totalSeasons=0;
            const season=trusted?g[seasonNumber]:null;
            const seasonsText=show.seasons.length?'Сезонов: '+siteSeasons+(totalSeasons?' из '+totalSeasons:''):'';
            const episodesText=seasonNumber?'сезон '+seasonNumber+': '+(season?have+' из '+season.total+' серий':have+' '+plural(have,'серия','серии','серий')):'';
            const complete=season?have>=season.aired && (!totalSeasons || seasonNumber>=totalSeasons):null;
            const tag=el('strong','release-tag coverage'+(complete?' complete':''),[seasonsText,episodesText].filter(Boolean).join(' · ') || have+' '+plural(have,'серия','серии','серий'));
            row.info.replaceChildren(tag);
            if(row.active)row.info.append(el('span','','Выбран сейчас'));
            row.score=complete?3:season?2+Math.min(0.99,have/Math.max(1,season.total))-1:1;
            sort();
        }catch(_){
            if(row.button.isConnected){row.info.textContent='Сайт не ответил';row.score=-1;sort();}
        }
    }
    function add(candidate){
        const site=new URL(candidate.url).origin;
        if(sites.has(site))return;
        if(candidate!==item){
            const name=searchText(candidate.title);
            const titleMatches=name===searchText(item.title) || (item.originalTitle && name===searchText(item.originalTitle));
            if(!titleMatches || candidate.kind!==item.kind || (year && candidate.year && String(candidate.year)!==String(year)))return;
        }
        sites.add(site);
        const active=current?.type==='site' && new URL(current.url).origin===site;
        const button=btn('',()=>chooseSiteSource(item,candidate),'option');
        const info=el('span','release-tags',active?'Выбран сейчас · проверяю серии…':'Проверяю серии…');
        button.append(el('strong','',sourceName(site)),info);button.dataset.site=site;
        if(active)button.setAttribute('aria-current','true');
        const row={button,info,score:0,order:rows.length,active};
        rows.push(row);list.append(button);
        if(mode==='tv' && (document.activeElement===back || !modal.contains(document.activeElement)))focus(button);
        count(row,candidate);
    }
    if(!tmdb)add(item);
    if(current?.type==='site' && current.url!==item.url)add({url:current.url,title:item.title,kind:item.kind,year:''});
    if(results)for(const site of results.sites)if(searchSites().includes(site.site))site.items.forEach(add);
    const pending=searchSites().filter(site=>!sites.has(site));
    let left=pending.length;
    function refresh(){
        status.textContent=left?'Ищу сериал на сайтах · осталось '+left:rows.length?'Выберите сайт — его серии появятся на странице.':'Ни на одном сайте сериал не найден. Попробуйте торрент.';
        if(!left && !rows.length && mode==='tv')focus(back);
    }
    refresh();
    for(const site of pending){
        titlesAt(site,item.title).then(data=>{
            if(!list.isConnected)return null;
            data.items.forEach(add);
            if(!sites.has(site) && item.originalTitle && searchText(item.originalTitle)!==searchText(item.title))
                return titlesAt(site,item.originalTitle).then(more=>{if(list.isConnected)more.items.forEach(add);});
            return null;
        }).catch(()=>{}).then(()=>{left--;if(list.isConnected)refresh();});
    }
    if(mode==='tv')focus(list.querySelector('button') || back);
}

// Episodes of the chosen website, for a page that does not come from that website (a TMDB card, another site).
function appendSiteParts(item,base,body,primary){
    const section=el('section','section');
    const status=el('p','note','Загружаю серии с '+sourceName(base)+'…');
    section.append(status);body.append(section);
    (async()=>{
        const show=await getDetail(base);
        if(!section.isConnected)return;
        let episodeRows=show.episodes;
        const firstSeason=show.activeSeason || show.seasons[0]?.url || '';
        const open=(part,isSeason)=>selectPart(part,isSeason,{catalogBase:base,
            parts:{seasons:show.seasons,episodes:episodeRows,sectionPage:isSeason?part.url:firstSeason}});
        if(!episodeRows.length && firstSeason){
            const first=await getDetail(firstSeason);
            episodeRows=first.episodes;
        }
        if(!section.isConnected)return;
        status.remove();
        if(!show.seasons.length && !episodeRows.length){
            section.append(el('p','note','На '+sourceName(base)+' серий не нашлось.'),btn('Выбрать другой источник',seriesSourceDialog,'secondary'));
            return;
        }
        if(show.seasons.length)section.append(el('h3','','Сезоны'),partList(show.seasons,firstSeason,true,open));
        if(episodeRows.length){
            const label=show.seasons.find(s=>s.url===firstSeason)?.label;
            const heading=el('div','shelf-head section episodes-head');
            heading.append(el('h3','',label?'Серии · '+label.toLowerCase():'Серии'),downloadButton(item,episodeRows.slice(),show.seasons,''));
            section.append(heading,partList(episodeRows,'',false,open));
            const next=nextEpisode(episodeRows,part=>part.url);
            setPrimary(primary,next.verb+' · '+next.part.label,()=>open(next.part,false));
        }
    })().catch(()=>{
        if(!section.isConnected)return;
        status.textContent=sourceName(base)+' не ответил.';
        section.append(btn('Повторить',()=>{section.remove();appendSiteParts(item,base,body,primary);},'secondary'));
    });
}
// The episode to offer first: the unfinished one, or the one after the last finished.
function nextEpisode(parts,pageOf){
    const pages=new Map(parts.map((part,i)=>[pageOf(part),i]));
    const last=viewings.find(row=>pages.has(row.page));
    if(!last)return {part:parts[0],verb:'Смотреть'};
    const index=pages.get(last.page);
    if(!last.finished)return {part:parts[index],verb:'Продолжить'};
    return {part:parts[index+1] || parts[index],verb:'Смотреть'};
}
function setPrimary(button,label,fn){
    if(!button?.isConnected)return;
    const text=button.querySelector('span:not(.icon)');
    if(text)text.textContent=label;
    button.setAttribute('aria-label',label);
    button.onclick=fn;
}

// Episodes inside the chosen torrent release, read through the built-in torrent engine.
const torrentListings=new Map();
function torrentListing(release){
    const key=release.magnet || JSON.stringify(release.episodes.map(row=>row.magnet));
    if(!torrentListings.has(key)){
        if(torrentListings.size>=10)torrentListings.delete(torrentListings.keys().next().value);
        const loading=release.episodes?Promise.resolve(groupedTorrent(release)):request('torrentFiles',{magnet:release.magnet});
        loading.catch(()=>{if(torrentListings.get(key)===loading)torrentListings.delete(key);});
        torrentListings.set(key,loading);
    }
    return torrentListings.get(key);
}
const torrentSeasonChoice=new Map();
function appendTorrentParts(item,source,body,primary){
    const release=source.release;
    const section=el('section','section torrent-parts');
    const status=el('p','note','Получаю серии из раздачи…');status.setAttribute('role','status');
    section.append(status);body.append(section);
    const slow=setTimeout(()=>{if(status.isConnected)status.textContent=slowTorrentPhrase;},8000);
    const year=item.year || detail?.year || '';
    function failed(e){
        clearTimeout(slow);
        if(!section.isConnected)return;
        section.replaceChildren();
        const retry=btn('Повторить',()=>{section.remove();appendTorrentParts(item,source,body,primary);},'secondary');
        if(e.code!=='torrentNoPeers' && !e.guideTried){
            // When the release's file list cannot be read right now (no network, engine error), the card still
            // lists the season's episodes from the episode guide; playing one tries the release again.
            episodeGuide(item,year).catch(()=>({})).then(guide=>{
                if(!section.isConnected)return;
                const known=Object.keys(guide).map(Number).filter(n=>n>0 && guide[n].aired>0).sort((a,b)=>a-b);
                if(!known.length){failed({...e,guideTried:true});return;}
                section.replaceChildren();
                const play=(n,ep)=>{rememberTorrent(item,release);torrentEpisode(item,year,{season:n,episode:ep});};
                let season=torrentSeasonChoice.get(item.url);
                if(!known.includes(season))season=known[known.length-1];
                const seasonsBox=el('div'),episodesBox=el('div');section.append(seasonsBox,episodesBox);
                const render=()=>{
                    const parts=[];for(let ep=1;ep<=guide[season].aired;ep++)parts.push({url:item.url+'#guide-'+season+'-'+ep,label:'Серия '+ep,season,episode:ep});
                    const heading=el('div','shelf-head section episodes-head');
                    heading.append(el('h3','',known.length>1?'Серии · сезон '+season:'Серии'));
                    episodesBox.replaceChildren(heading,partList(parts,'',false,part=>play(season,part.episode)));
                };
                if(known.length>1){
                    const seasonParts=known.map(n=>({url:'guide-season:'+n,label:'Сезон '+n}));
                    const draw=()=>seasonsBox.replaceChildren(el('h3','section','Сезоны'),partList(seasonParts,'guide-season:'+season,true,part=>{
                        season=partNumber(part);torrentSeasonChoice.set(item.url,season);draw();render();
                        focus(episodesBox.querySelector('[data-episode]'));
                    }));
                    draw();
                }
                render();
                setPrimary(primary,'Смотреть · '+(known.length>1?'Сезон '+season+', серия 1':'Серия 1'),()=>play(season,1));
            });
            return;
        }
        if(e.code==='torrentNoPeers'){
            section.append(el('p','note',errorPhrase(e)),retry,btn('Выбрать другую раздачу',()=>seriesTorrentPicker(item,year,closeDialog),'secondary'));
        }else{
            section.append(el('p','note',errorPhrase(e)),retry);
        }
        setPrimary(primary,'Смотреть',()=>{section.scrollIntoView({block:'center'});focus(retry);});
    }
    Promise.all([torrentListing(release),episodeGuide(item,year).catch(()=>({}))]).then(([torrent,guide])=>{
        clearTimeout(slow);
        if(!section.isConnected)return;
        const entries=torrentEpisodeEntries(torrent.files);
        const page=entry=>item.url+'#torrent-'+torrent.hash+'-'+entry.file.id;
        const playable=entries.filter(entry=>/\.(?:mkv|mp4|m4v|avi|ts|m2ts|webm|mov)$/i.test(entry.name) || entry.file.magnet);
        const numbered=playable.filter(entry=>entry.episode!==null);
        const files=numbered.length?numbered:playable;
        status.remove();
        if(!files.length){failed({code:'empty'});return;}
        const seasonsIn=[...new Set(numbered.map(entry=>entry.season || 1))].sort((a,b)=>a-b);
        const launch=entry=>{
            rememberTorrent(item,release);
            torrentPickerReturn={url:item.url,hash:torrent.hash,open(){localTorrentDialog(item,release,closeDialog,this.hint);}};
            launchTorrentEntry(item,torrent,entries,entry);
        };
        const lastSeen=viewings.find(row=>files.some(entry=>page(entry)===row.page));
        const seenEntry=lastSeen && files.find(entry=>page(entry)===lastSeen.page);
        let season=torrentSeasonChoice.get(item.url) ?? (seenEntry?.season || seasonsIn[0] || 1);
        if(numbered.length && !seasonsIn.includes(season))season=seasonsIn[0];
        const seasonsBox=el('div'), episodesBox=el('div');
        section.append(seasonsBox,episodesBox);
        function render(){
            episodesBox.replaceChildren();
            const own=numbered.length?files.filter(entry=>(entry.season || 1)===season):files;
            const parts=own.map(entry=>({url:page(entry),label:entry.episode!==null?'Серия '+entry.episode:entry.name,season:entry.season || season,entry}));
            const g=guide[season];
            const heading=el('div','shelf-head section episodes-head');
            const count=numbered.length && g?' · '+own.length+' из '+g.total:'';
            heading.append(el('h3','',(seasonsIn.length>1?'Серии · сезон '+season:'Серии')+count));
            episodesBox.append(heading,partList(parts,lastSeen?.page || '',false,part=>launch(part.entry)));
        }
        if(seasonsIn.length>1){
            const seasonParts=seasonsIn.map(n=>({url:'torrent-season:'+n,label:'Сезон '+n}));
            const draw=()=>{
                seasonsBox.replaceChildren(el('h3','section','Сезоны'),partList(seasonParts,'torrent-season:'+season,true,part=>{
                    season=partNumber(part);torrentSeasonChoice.set(item.url,season);draw();render();
                    focus(episodesBox.querySelector('[data-episode]'));
                }));
            };
            draw();
        }
        render();
        const all=numbered.length?numbered:files;
        const next=nextEpisode(all,page);
        const name=next.part.episode!==null?(seasonsIn.length>1?'Сезон '+(next.part.season || 1)+', серия ':'Серия ')+next.part.episode:next.part.name;
        setPrimary(primary,next.verb+' · '+name,()=>launch(next.part));
    }).catch(failed);
}

// Where the open title can be watched, looked up quietly while its card is open so «Смотреть» already knows:
// on websites, through a torrent, or nowhere. Only the open card is searched, never the grid; one search per
// title per session; it starts after the card has settled and stops asking sites once the viewer leaves the card.
const availabilities=new Map();
const availabilityDelay=1500;
function availabilityFor(item){return item && availabilities.get(item.url) || null;}
function sameSeries(item,candidate,year){
    if(candidate.url===item.url)return true;
    const name=searchText(candidate.title);
    const titleMatches=name===searchText(item.title) || (item.originalTitle && name===searchText(item.originalTitle));
    return titleMatches && candidate.kind===item.kind && !(year && candidate.year && String(candidate.year)!==String(year));
}
function prefetchSources(item){
    if(!item || !['Фильм','Сериал'].includes(item.kind) || availabilities.has(item.url))return;
    if(item.kind==='Сериал' && seriesSource(item))return;
    const year=item.year || detail?.year || '';
    const tmdb=!!tmdbTitle(item.url);
    const own=tmdb?null:new URL(item.url).origin;
    const state={sites:{done:false,count:own?1:0,failed:0,origins:new Set(own?[own]:[])},
        torrents:{done:false,count:0,failed:false},listeners:new Set(),stopped:false};
    if(availabilities.size>=30)availabilities.delete(availabilities.keys().next().value);
    availabilities.set(item.url,state);
    const notify=()=>{for(const fn of state.listeners)try{fn(state);}catch(_){}};
    const here=()=>currentItem?.url===item.url;
    setTimeout(()=>{
        if(!here()){availabilities.delete(item.url);return;}
        searchTorrents(item,year,undefined).then(data=>{state.torrents.count=data.items.length;},()=>{state.torrents.failed=true;})
            .then(()=>{state.torrents.done=true;notify();});
        if(torrentOnly()){state.sites.done=true;notify();return;}
        const queue=searchSites().filter(site=>site!==own);
        let running=0;
        // Two sites at a time, so a weak TV box keeps its network and CPU for the card itself.
        function next(){
            if(state.sites.done)return;
            if(!queue.length || !here()){
                if(running)return;
                // Left before every site answered: forget the partial answer, the next visit asks again (cached sites are instant).
                if(queue.length){state.stopped=true;availabilities.delete(item.url);notify();return;}
                state.sites.done=true;notify();return;
            }
            const site=queue.shift();running++;
            const found=data=>data.items.some(candidate=>sameSeries(item,candidate,year));
            titlesAt(site,item.title).then(data=>{
                if(found(data))return true;
                if(item.originalTitle && searchText(item.originalTitle)!==searchText(item.title))return titlesAt(site,item.originalTitle).then(found);
                return false;
            }).then(hit=>{if(hit && !state.sites.origins.has(site)){state.sites.origins.add(site);state.sites.count++;notify();}},
                ()=>{state.sites.failed++;})
                .then(()=>{running--;next();});
        }
        next();next();
    },availabilityDelay);
}
function watchAvailability(item,fn){
    const state=availabilityFor(item);if(!state)return ()=>{};
    state.listeners.add(fn);fn(state);
    return ()=>state.listeners.delete(fn);
}
// 'sites' or 'torrent' when the search has finished and only that way has the title; '' otherwise.
function onlyWay(state,item){
    if(!state || state.stopped || !state.sites.done || !state.torrents.done)return '';
    const sites=state.sites.count>0 || (item.kind!=='Сериал' && !!kinopoiskId(item,detail));
    const sitesKnown=sites || state.sites.failed===0;
    const torrents=state.torrents.count>0, torrentsKnown=torrents || !state.torrents.failed;
    if(sites && !torrents && torrentsKnown)return 'sites';
    if(torrents && !sites && sitesKnown)return 'torrent';
    return '';
}
function availabilityText(state,way,fallback,item){
    if(!state || state.stopped)return fallback;
    if(way==='sites'){
        const s=state.sites;
        if(s.count)return s.done?'Есть на '+s.count+' '+plural(s.count,'сайте','сайтах','сайтах'):'Есть на '+s.count+' '+plural(s.count,'сайте','сайтах','сайтах')+' · ищу ещё…';
        if(!s.done)return 'Ищу на сайтах…';
        if(item.kind!=='Сериал' && kinopoiskId(item,detail))return fallback;
        return s.failed?fallback:'На сайтах не нашлось';
    }
    const t=state.torrents;
    if(!t.done)return 'Ищу раздачи…';
    if(t.failed)return fallback;
    return t.count?'Найдено '+t.count+' '+plural(t.count,'раздача','раздачи','раздач'):'Раздач не нашлось';
}
