'use strict';
// Catalogue sections built from every enabled site: films, series or everything at once.
// Each site is read page by page as the viewer scrolls; titles found on several sites are merged.
const feeds=new Map();
function feedKind(category){return category==='Фильмы'?'Фильм':category==='Сериалы'?'Сериал':'';}
function feedFor(category){
    const sites=searchSites();
    let feed=feeds.get(category);
    if(!feed || feed.signature!==sites.join(' ')){
        feed={category,kind:feedKind(category),signature:sites.join(' '),listeners:new Set(),
            sites:sites.map(site=>({site,root:site,pages:[],visited:new Set(),started:false,busy:false,done:false,error:'',items:[]}))};
        feeds.set(category,feed);
    }
    return feed;
}
function feedBusy(feed){return feed.sites.some(s=>s.busy);}
function feedDone(feed){return feed.sites.every(s=>s.done);}
async function feedStep(feed,site){
    if(site.busy || site.done)return;
    // A mirror that failed recently is left out of this feed while others still work, so it does not stall the rows.
    if(!site.started && siteResting(site.site) && feed.sites.some(other=>!other.done && !siteResting(other.site))){
        site.done=true;feed.listeners.forEach(fn=>fn());return;
    }
    site.busy=true;
    try{
        if(!site.started){
            site.started=true;
            const data=home && home.root===site.site ? home : await catalogPage(site.site);
            site.root=data.root || site.site;
            const own=feed.kind && data.categories && data.categories[feed.category];
            if(own){
                // The site has a page of its own for films or series: read that instead of the mixed front page.
                const first=await catalogPage(site.root,own);
                site.items.push(...first.items);
                if(first.next){site.visited.add(first.next);site.pages.push(first.next);}
            }else{
                site.items.push(...data.items);
                if(data.next){site.visited.add(data.next);site.pages.push(data.next);}
            }
        }else{
            const page=site.pages.shift();
            if(page){
                const data=await catalogPage(site.root,page);
                site.items.push(...data.items);
                if(data.next && !site.visited.has(data.next)){site.visited.add(data.next);site.pages.push(data.next);}
            }
        }
        if(!site.pages.length)site.done=true;
    }catch(e){site.error=e.message;site.done=true;}
    finally{site.busy=false;feed.listeners.forEach(fn=>fn());}
}
// Asks every site that still has pages for its next one; resolves when all of them answered.
function feedMore(feed){
    if(feed.fetching)return feed.fetching;
    const sites=feed.sites.filter(site=>!site.busy && !site.done);
    let index=0;
    async function fetchAvailable(){
        while(index<sites.length){
            await feedStep(feed,sites[index++]);
            if(index<sites.length)await afterFrame();
        }
    }
    const lanes=Math.min(3,sites.length);
    feed.fetching=Promise.all(Array.from({length:lanes},fetchAvailable)).finally(()=>{feed.fetching=null;});
    return feed.fetching;
}
// Merged titles of the feed, sites interleaved so one large catalogue does not push the others away.
function feedGroups(feed){
    const groups=new Map(), order=[];
    const longest=Math.max(0,...feed.sites.map(s=>s.items.length));
    for(let i=0;i<longest;i++){
        for(const site of feed.sites){
            const item=site.items[i];
            if(!item || (feed.kind && item.kind!==feed.kind))continue;
            const key=searchKey(item);
            let group=groups.get(key);
            if(group && group.items.some(other=>siteName(other.url)===siteName(item.url)))continue;
            if(!group){group={key,items:[]};groups.set(key,group);order.push(group);}
            group.items.push(item);
        }
    }
    // Titles already shown keep their place; a site that answers later only adds to the end.
    if(!feed.positions)feed.positions=new Map();
    const positions=feed.positions;
    for(const group of order)if(!positions.has(group.key))positions.set(group.key,positions.size);
    return order.sort((a,b)=>positions.get(a.key)-positions.get(b.key));
}
function feedEntries(groups){
    return groups.map(group=>{
        const item=group.items[0];
        const where=group.items.length>1?'Сайтов: '+group.items.length:siteName(item.url);
        return {item,focusId:group.key,meta:meta(item)+' · '+where,open:button=>openGroup(group,button)};
    });
}
// Loads the next pages when the marker comes within a screen of the viewport (touch scrolling or the remote).
function autoLoad(marker,load){
    if(!('IntersectionObserver' in window))return;
    let running=false;
    const watcher=new IntersectionObserver(async entries=>{
        if(!marker.isConnected){watcher.disconnect();return;}
        if(running || !entries.some(e=>e.isIntersecting))return;
        running=true;
        try{await load();}finally{running=false;}
        // Still in view after the load (short page): keep going.
        if(marker.isConnected){watcher.unobserve(marker);watcher.observe(marker);}
    },{rootMargin:'0px 0px 900px 0px'});
    watcher.observe(marker);
}
function showFeed(category,token){
    const feed=feedFor(category);
    const title=el('div','feed-head');title.append(el('h1','page-title',category),el('span','note feed-state',''));
    const host=posterGrid([]);
    const marker=el('div','feed-marker');
    root.append(title,host,marker);
    function render(){
        if(token!==version || !host.isConnected)return;
        const groups=feedGroups(feed);
        const answered=feed.sites.filter(s=>s.started && !s.busy).length;
        title.querySelector('.feed-state').textContent='Источников: '+answered+' из '+feed.sites.length+' · Найдено: '+groups.length;
        const done=feedDone(feed);
        updatePosterGrid(host,feedEntries(groups),done?0:Math.max(0,8-groups.length));
        if(done && !marker.children.length){
            if(groups.length)marker.textContent='Это всё, что нашлось.';
            else failure({code:feed.sites.every(site=>site.error)?'unavailable':'empty'},()=>{
                feeds.delete(category);showHome();
            },marker);
        }
        settleFocus();
    }
    feed.listeners.add(render);
    render();
    if(!feed.sites.some(s=>s.started))feedMore(feed);
    autoLoad(marker,()=>feedDone(feed)?Promise.resolve():feedMore(feed));
    // Forget the listener once the section is left.
    const cleanup=setInterval(()=>{if(!host.isConnected){feed.listeners.delete(render);clearInterval(cleanup);}},2000);
}
// A home-screen shelf filled from the feed as sites answer.
function feedShelf(category,title,excluded=new Set()){
    const feed=feedFor(category);
    const initialSlots=8, limit=24;
    const host=posterGrid([],initialSlots,true);
    const block=shelf(title,host,category);
    const visible=new Map();
    let scheduled=false, shown=initialSlots;
    function schedule(){
        if(scheduled)return;
        scheduled=true;
        requestAnimationFrame(()=>{
            scheduled=false;
            render();
        });
    }
    function render(){
        if(!host.isConnected){feed.listeners.delete(schedule);return;}
        for(const group of feedGroups(feed)){
            if(excluded.has(group.key))continue;
            if(visible.size<limit || visible.has(group.key))visible.set(group.key,group);
        }
        const loading=feedBusy(feed) || feed.sites.some(s=>!s.started && !s.done);
        const entries=feedEntries([...visible.values()]).map(entry=>({...entry,meta:meta(entry.item)}));
        updatePosterGrid(host,entries.slice(0,shown),loading?Math.max(0,initialSlots-visible.size):0);
        block.hidden=!visible.size && !loading;
        settleFocus();
        if(entries.length>shown){shown+=initialSlots;schedule();}
    }
    feed.listeners.add(schedule);
    if(!feed.sites.some(s=>s.started)){
        if('IntersectionObserver' in window){
            const observer=new IntersectionObserver(entries=>{
                if(!block.isConnected){observer.disconnect();return;}
                if(entries.some(entry=>entry.isIntersecting)){
                    observer.disconnect();feedMore(feed);
                }
            },{rootMargin:'0px 0px 96px 0px'});
            observer.observe(block);
        }else afterFrame().then(()=>{if(block.isConnected)feedMore(feed);});
    }
    schedule();
    return block;
}
