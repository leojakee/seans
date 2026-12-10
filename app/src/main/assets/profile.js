'use strict';

const deviceBackupKeys=['mode','tiles','sites','siteNames','disabledSites','preferredSite','defaultVideoPlayer','defaultTorrentPlayer','genreShelves'];
const personalBackupKeys=['favorites','recentSearches','seriesTorrents'];
const seriesBackupKey=key=>key.startsWith('series-source-v1:') || key.startsWith('series-alias:') || key.startsWith('releaseFilters:') || key.startsWith('seriesSource:');

async function exportProfile(){
    beginDialog('profile-backup','Резервная копия профиля');
    const status=el('p','note','Собираю данные профиля…');status.setAttribute('role','status');modal.append(status);
    try{
        const native=await request('profileBackup',{});
        if(!status.isConnected)return;
        const local={}, settings={};
        for(const key of personalBackupKeys){
            const value=localStorage.getItem(storeKey(key));if(value!==null)local[key]=value;
        }
        const profile=activeProfile();
        for(let i=0;i<localStorage.length;i++){
            const raw=localStorage.key(i);
            const suffix='@'+profile;
            const key=profile==='main'?raw:raw.endsWith(suffix)?raw.slice(0,-suffix.length):'';
            if(seriesBackupKey(key) && !/@p[a-z0-9]+$/.test(key))local[key]=localStorage.getItem(raw);
        }
        for(const key of deviceBackupKeys){
            const value=localStorage.getItem(key);if(value!==null)settings[key]=value;
        }
        const text=JSON.stringify({app:'seans',kind:'profile',format:1,name:profileName(),local,settings,native},null,2);
        status.textContent='В копию входят избранное, история, позиции просмотра, свои сайты и отключённые источники.';
        const save=ibtn('download','Сохранить файл',()=>Cinema.saveProfileBackup(text),'primary');
        modal.append(save);focus(save);
    }catch(error){
        if(status.isConnected){
            status.textContent='Не удалось собрать резервную копию.';
            const retry=btn('Повторить',exportProfile);modal.append(retry);focus(retry);
        }
    }
}
function importProfile(){
    beginDialog('profile-import','Восстановить профиль');
    const status=el('p','note','Выберите JSON-копию «Сеанса». Она откроется как отдельный профиль.');
    status.setAttribute('role','status');
    const pick=btn('Выбрать файл',()=>{
        fileImportTarget={token:++serial,button:pick,apply:(text,error)=>{
            if(error){status.textContent=error;return;}
            let backup;
            try { backup=JSON.parse(text); }catch(_){}
            if(!validProfileBackup(backup)){status.textContent='Это не похоже на резервную копию профиля «Сеанса».';return;}
            status.textContent='Восстановить профиль «'+backup.name+'» и применить сохранённые настройки приложения?';
            const previous=modal.querySelector('.restore-profile');if(previous)previous.remove();
            const confirm=btn('Восстановить профиль',()=>restoreProfile(backup,status,confirm),'primary restore-profile');
            modal.append(confirm);focus(confirm);
        }};
        Cinema.pickImport(fileImportTarget.token);
    },'secondary');
    modal.append(status,pick);focus(pick);
}
function validProfileBackup(data){
    const object=value=>value && typeof value==='object' && !Array.isArray(value);
    if(!object(data) || data.app!=='seans' || data.kind!=='profile' || data.format!==1 ||
        typeof data.name!=='string' || !data.name.trim() || data.name.length>40 ||
        !object(data.local) || !object(data.settings) || !object(data.native) || !Array.isArray(data.native.history))return false;
    if(![data.local,data.settings].every(group=>Object.values(group).every(value=>typeof value==='string')))return false;
    const rows=key=>readJson(data.local[key],'[]');
    const validTitle=item=>object(item) && typeof item.title==='string' && typeof item.url==='string' &&
        (item.url.startsWith('https://') || item.url.startsWith('content://'));
    const favorites=rows('favorites'), searches=rows('recentSearches'), torrents=rows('seriesTorrents');
    if(!Array.isArray(favorites) || !favorites.every(validTitle) || !Array.isArray(searches) ||
        !searches.every(term=>typeof term==='string') || !Array.isArray(torrents) ||
        !torrents.every(row=>validTitle(row) && typeof row.magnet==='string' && row.magnet.startsWith('magnet:?')))return false;
    const urls=key=>{
        const value=readJson(data.settings[key],'[]');
        return Array.isArray(value) && value.every(url=>typeof url==='string' && /^https:\/\/[^/]+$/.test(url));
    };
    const tiles=readJson(data.settings.tiles,'{}');
    const names=readJson(data.settings.siteNames,'{}');
    return object(names) && Object.values(names).every(v=>typeof v==='string') && object(tiles) && urls('sites') && urls('disabledSites') &&
        Object.entries(data.local).every(([key,value])=>!key.startsWith('series-alias:') || value.startsWith('series-source-v1:'));

}
async function restoreProfile(backup,status,confirm){
    const id='p'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);
    const changed=[];
    function set(key,value){
        changed.push([key,localStorage.getItem(key)]);
        if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);
    }
    confirm.disabled=true;status.textContent='Восстанавливаю профиль…';
    try{
        for(const [key,value] of Object.entries(backup.local)){
            if(personalBackupKeys.includes(key) || seriesBackupKey(key))set(key+'@'+id,value);
        }
        for(const key of deviceBackupKeys){
            set(key,Object.prototype.hasOwnProperty.call(backup.settings,key)?backup.settings[key]:null);
        }
        set('profiles',JSON.stringify([...profiles(),{id,name:backup.name.trim()}]));
        await request('profileRestore',{...backup.native,id});
    }catch(error){
        for(const [key,old] of changed.reverse()){
            try {if(old===null)localStorage.removeItem(key);else localStorage.setItem(key,old);}catch(_){}
        }
        if(status.isConnected){status.textContent='Не удалось восстановить профиль.';confirm.disabled=false;focus(confirm);}
        return;
    }
    if(!status.isConnected)return;
    mirror=Cinema.mirror();home=null;feeds.clear();applyMode(localStorage.getItem('mode')==='tv'?'tv':'mobile');
    switchProfile(id);
}
