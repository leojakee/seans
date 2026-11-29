import React, {useState, useId} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import createCache from '@emotion/cache';
import {CacheProvider} from '@emotion/react';
import {ThemeProvider, createTheme} from '@mui/material/styles';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import CardActionArea from '@mui/material/CardActionArea';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Switch from '@mui/material/Switch';
import FormControlLabel from '@mui/material/FormControlLabel';
import TextField from '@mui/material/TextField';
import MovieIcon from '@mui/icons-material/MovieOutlined';
import SearchIcon from '@mui/icons-material/SearchRounded';
import LibraryIcon from '@mui/icons-material/BookmarksOutlined';
import SettingsIcon from '@mui/icons-material/SettingsOutlined';
import TuneIcon from '@mui/icons-material/TuneRounded';
import TvIcon from '@mui/icons-material/TvRounded';
import PhoneIcon from '@mui/icons-material/SmartphoneRounded';
import PlayIcon from '@mui/icons-material/PlayArrowRounded';
import ExpandLessIcon from '@mui/icons-material/ExpandLessRounded';
import HomeIcon from '@mui/icons-material/HomeOutlined';
import SeriesIcon from '@mui/icons-material/LiveTvOutlined';
import ListIcon from '@mui/icons-material/ViewModuleOutlined';
import ResumeIcon from '@mui/icons-material/HistoryRounded';
import DownloadIcon from '@mui/icons-material/DownloadRounded';
import MicIcon from '@mui/icons-material/MicRounded';

const cache=createCache({key:'seans',nonce:document.querySelector('meta[name=style-nonce]').content,prepend:true});
const theme=createTheme({
    palette:{mode:'dark',primary:{main:'#ff902b',contrastText:'#1b1006'},background:{default:'#121315',paper:'#202124'},
        text:{primary:'#ffffff',secondary:'#a9adb1'}},
    shape:{borderRadius:14}, typography:{fontFamily:'Roboto, Arial, sans-serif',button:{textTransform:'none',fontWeight:600}},
    // A remote control always focuses "by keyboard": the focus ripple then sticks as an oval over the label.
    // Focus is drawn by screen.css instead.
    components:{MuiButton:{defaultProps:{disableElevation:true,focusRipple:false}},MuiIconButton:{defaultProps:{focusRipple:false}},
        MuiTextField:{defaultProps:{size:'small',variant:'outlined'}}}
});
function themed(content){return <CacheProvider value={cache}><ThemeProvider theme={theme}>{content}</ThemeProvider></CacheProvider>;}

// Catalogue requests replace DOM sections as results arrive. Dispose their React roots on removal.
class MaterialRegion extends HTMLElement {
    connectedCallback(){
        if(!this.reactRoot)this.reactRoot=createRoot(this);
        flushSync(()=>this.reactRoot.render(themed(this.view)));
    }
    disconnectedCallback(){
        Promise.resolve().then(()=>{
            if(!this.isConnected && this.reactRoot){this.reactRoot.unmount();this.reactRoot=null;}
        });
    }
}
customElements.define('seans-region',MaterialRegion);
function region(view,className){
    const host=document.createElement('seans-region');host.view=view;host.className=className;return host;
}
// Re-render a region with new content; React keeps the existing cards, so focus and scroll stay put.
function updateRegion(host,view){
    host.view=view;
    if(host.reactRoot)flushSync(()=>host.reactRoot.render(themed(view)));
}

// Sections of the bottom bar (phone) and of the side menu (both modes); opened through window.openSection.
const sections=[['home','Главная',HomeIcon],['search','Поиск',SearchIcon],['downloads','Загрузки',DownloadIcon],['library','Моё',LibraryIcon]];
const menu=[['home','Главная',HomeIcon],['catalog','Каталог',ListIcon],['movies','Фильмы',MovieIcon],['series','Сериалы',SeriesIcon],
    ['continue','Досмотреть',ResumeIcon],['downloads','Загрузки',DownloadIcon],['search','Поиск',SearchIcon],['library','Избранное',LibraryIcon],['settings','Настройки',SettingsIcon]];
// The logo: a ticket-shaped play button and the name beside it.
function Logo(){
    const fill=useId();
    return <div className="brand" aria-label="Сеанс">
        <svg className="logo-mark" viewBox="0 0 32 32" aria-hidden="true">
            <defs>
                <linearGradient id={fill} x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0" stopColor="#ffd08a"/>
                    <stop offset=".46" stopColor="#ff9b39"/>
                    <stop offset="1" stopColor="#ee661f"/>
                </linearGradient>
            </defs>
            <path fill={'url(#'+fill+')'} fillRule="evenodd"
                d="M9 3h14a6 6 0 0 1 6 6v3.8a3.2 3.2 0 0 0 0 6.4V23a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6v-3.8a3.2 3.2 0 0 0 0-6.4V9a6 6 0 0 1 6-6zm3.5 8.2v9.6a1.3 1.3 0 0 0 2 1.1l8-4.8a1.3 1.3 0 0 0 0-2.2l-8-4.8a1.3 1.3 0 0 0-2 1.1z"/>
            <path d="M9 4.25h14" fill="none" stroke="#fff1d6" strokeOpacity=".55" strokeWidth=".75" strokeLinecap="round"/>
        </svg>
        <span className="logo-text">Сеанс</span>
    </div>;
}
function Chrome({active,section,menuOpen,tv}){
    return <>
        {!tv && <header className="topbar">
            <Logo/>
            <IconButton aria-label="Настройки" onClick={()=>window.openSection('settings')}><SettingsIcon/></IconButton>
        </header>}
        {!tv && <nav id="tabs" aria-label="Разделы">{sections.map(([id,label,Icon])=>
            <IconButton key={id} data-tab={id} className={active===id?'on':''} aria-current={active===id?'page':undefined}
                aria-label={id==='home'?'Главная и меню':label} aria-expanded={id==='home'?menuOpen:undefined}
                aria-controls={id==='home'?'sidemenu':undefined}
                onClick={()=>id==='home'?window.homeNavigation():window.openSection(id)}>
                <span className="tab-icon"><Icon/>{id==='home' && <ExpandLessIcon className="home-chevron" aria-hidden="true"/>}</span><span className="tab-label">{label}</span>
            </IconButton>)}</nav>}
        <div id="menu-scrim" className={menuOpen?'open':''} onClick={()=>window.closeMenu()} aria-hidden="true"/>
        <aside id="sidemenu" className={menuOpen?'open':''} aria-label="Разделы" inert={!tv && !menuOpen}>
            {tv && <div className="menu-head"><Logo/></div>}
            {menu.map(([id,label,Icon])=><Button key={id} data-menu={id} className={section===id?'on':''} startIcon={<Icon/>}
                aria-label={label} aria-current={section===id?'page':undefined} tabIndex={tv && !menuOpen?-1:undefined}
                onClick={()=>tv && !menuOpen?window.toggleMenu():window.openSection(id)}><span className="drawer-label">{label}</span></Button>)}
        </aside>
    </>;
}
const chrome=createRoot(document.getElementById('chrome'));
const chromeState={active:'home',section:'home',menuOpen:false};
function drawChrome(change){Object.assign(chromeState,change);flushSync(()=>chrome.render(themed(<Chrome {...chromeState}/>)));}
function selectTab(tab,section=tab,tv=false){drawChrome({active:tab,section,tv});}
selectTab('home');
const surface=createRoot(document.getElementById('veil'));
flushSync(()=>surface.render(themed(<Paper component="section" id="modal" className="modal" role="dialog"
    aria-modal="true" aria-labelledby="modalTitle" elevation={8}/>)));

function PosterImage({url}){
    const [state,setState]=useState('loading');
    return <>
        {state==='loading' && <span className="sk-art poster-loading" aria-hidden="true"/>}
        {state!=='failed' && <img className={state==='loading'?'poster-image poster-awaiting':'poster-image'} src={url} alt="" loading="lazy"
            onLoad={()=>setState('ready')} onError={()=>setState('failed')}/>}
    </>;
}
function PosterGrid({entries,placeholders=0}){
    return <>
        {entries.map(({item,title,meta,focusId,open,progress})=>
        <CardActionArea key={focusId||item.url} className="card" data-url={item.url} data-focus-id={focusId}
            onClick={e=>open(e.currentTarget)}>
            <span className="art">
                <span className="art-fallback" aria-hidden="true">{(title||item.title||'').slice(0,1)}</span>
                {item.poster?.startsWith('https://') && <PosterImage key={item.poster} url={item.poster}/>}
                {item.kind==='Сериал' && <span className="tag-tv">TV</span>}
                {item.score && <span className="score">{item.score}</span>}
                {progress>0 && <span className="progress"><i style={{width:Math.min(100,Math.round(progress*100))+'%'}}/></span>}
            </span>
            <strong>{title||item.title}</strong><small>{meta}</small>
        </CardActionArea>)}
        {Array.from({length:placeholders},(_,i)=><div key={'placeholder-'+i} aria-hidden="true">
            <div className="sk-art"/><div className="sk-line"/><div className="sk-line short"/>
        </div>)}
    </>;
}
function ModeOptions({choose}){
    return [['tv','Телевизор','Управление пультом',TvIcon],['mobile','Телефон','Сенсорное управление',PhoneIcon]].map(([id,label,hint,Icon])=>
        <Button key={id} variant="outlined" data-mode={id} className="mode-choice" startIcon={<Icon/>} onClick={()=>choose(id)}>
            <span><strong>{label}</strong><small>{hint}</small></span>
        </Button>);
}
function SettingsRow({label,value,onClick}){
    return <Button className="settings-row" onClick={onClick}>
        <span>{label}</span><span className="settings-value">{value}<span aria-hidden="true">›</span></span>
    </Button>;
}
function SettingsChoices({tv,maximum,sites,changeMode,changeSites,setMaximum,tiles,changeTiles,betaUpdates,setBetaUpdates,
    alerts,setAlerts,openUpdates,available,openMetadata,metadataConnected,openCatalog,videoPlayer,torrentPlayer,changeVideoPlayer,changeTorrentPlayer}){
    const [enabled,setEnabled]=useState(maximum);
    const [beta,setBeta]=useState(betaUpdates);
    const [notifications,setNotifications]=useState(alerts);
    const [latest,setLatest]=useState(available);
    return <>
        <section className="settings-group">
            <h2>Интерфейс и просмотр</h2>
            <SettingsRow label="Режим" value={tv?'Телевизор':'Телефон'} onClick={changeMode}/>
            <SettingsRow label="Плитки" value={tiles} onClick={changeTiles}/>
            <SettingsRow label="Видеоплеер" value={videoPlayer} onClick={changeVideoPlayer}/>
            <SettingsRow label="Открытие торрентов" value={torrentPlayer} onClick={changeTorrentPlayer}/>
            <FormControlLabel className="settings-row" labelPlacement="start" label="Всегда максимальное качество"
                control={<Switch checked={enabled} onChange={(_,value)=>{setMaximum(value);setEnabled(value);}}/>}/>
            <FormControlLabel className="settings-row" labelPlacement="start" label="Уведомления о новых сериях"
                control={<Switch checked={notifications} onChange={(_,value)=>{setAlerts(value);setNotifications(value);}}/>}/>
        </section>
        <section className="settings-group">
            <h2>Источники</h2>
            <SettingsRow label="Источники поиска" value={sites} onClick={changeSites}/>
            <SettingsRow label="Основной каталог" onClick={openCatalog}/>
            <SettingsRow label="ПоискКино" value={metadataConnected?'Подключён':'Подключить'} onClick={openMetadata}/>
        </section>
        <section className="settings-group">
            <h2>Обновления</h2>
            <SettingsRow label="Проверить обновления" value={latest} onClick={openUpdates}/>
            <FormControlLabel className="settings-row" labelPlacement="start" label="Участвовать в бета-тестировании"
                control={<Checkbox checked={beta} onChange={async(_,value)=>{
                    setBeta(value);setLatest('');
                    const next=await setBetaUpdates(value);
                    if(next!==null)setLatest(next);
                }}/>}/>
        </section>
    </>;
}
function EntryField({tv,htmlInput,...props}){
    const [editing,setEditing]=useState(false);
    function activate(input){
        if(!tv || editing)return;
        input.blur();
        flushSync(()=>setEditing(true));
        input.focus();
    }
    return <TextField {...props} slotProps={{
        input:{readOnly:tv && !editing},
        htmlInput:{...htmlInput,onClick:e=>activate(e.currentTarget),onBlur:()=>setEditing(false),
            onKeyDown:e=>{
                if(tv && !editing && e.key==='Enter'){e.preventDefault();activate(e.currentTarget);}
            }}
    }}/>;
}
function SearchForm({tv,draft,initial,open,fields,onDraft,onSubmit,onToggle,onChange,onReset,count,voice}){
    const [expanded,setExpanded]=useState(open);
    const [filters,setFilters]=useState(initial);
    function update(key,value){
        const next={...filters,[key]:value};setFilters(next);onChange(key,value);
    }
    return <>
        <form className="mui-search-form" onSubmit={e=>{e.preventDefault();onSubmit(e.currentTarget.elements.query.value);}}>
            <EntryField tv={tv} fullWidth name="query" id="title-query" label="Название или ссылка" type="search" defaultValue={draft}
                onChange={e=>onDraft(e.target.value)} htmlInput={{enterKeyHint:'search',autoComplete:'off'}}/>
            {voice && <IconButton className="voice-button" aria-label="Голосовой поиск" onClick={voice}><MicIcon/></IconButton>}
            <Button type="submit" variant="contained" startIcon={<SearchIcon/>}>Найти</Button>
        </form>
        <Button id="search-filter-toggle" variant={expanded?'contained':'outlined'} startIcon={<TuneIcon/>}
            aria-expanded={expanded} aria-controls="search-filters" onClick={()=>{setExpanded(!expanded);onToggle(!expanded);}}>
            Фильтры{count(filters)?' · '+count(filters):''}
        </Button>
        <Paper id="search-filters" className="mui-filters" variant="outlined" hidden={!expanded}>
            {fields.map(({key,label,choices})=>choices?
                <TextField key={key} id={'filter-'+key} select label={label} value={filters[key]} onChange={e=>update(key,e.target.value)}
                    slotProps={{inputLabel:{shrink:true},select:{native:true,inputProps:{'data-filter':key}}}}>
                    {choices.map(([v,text])=><option key={v} value={v}>{text}</option>)}
                </TextField>:
                <EntryField tv={tv} key={key} id={'filter-'+key} label={label} value={filters[key]} placeholder="Любой" onChange={e=>update(key,e.target.value.trim())}
                    htmlInput={{inputMode:'numeric',maxLength:4,'data-filter':key}}/>)}
            <Button variant="text" onClick={onReset}>Сбросить фильтры</Button>
        </Paper>
    </>;
}
window.SeansUI={
    selectTab, menu:open=>drawChrome({menuOpen:open}),
    grid:(entries,placeholders)=>region(<PosterGrid entries={entries} placeholders={placeholders}/>,'grid'),
    updateGrid:(host,entries,placeholders)=>updateRegion(host,<PosterGrid entries={entries} placeholders={placeholders}/>),
    modes:choose=>region(<ModeOptions choose={choose}/>,'mui-modes'),
    playActions:(label,alternate,play,externalByDefault=false)=>region(<>
        <Button variant="contained" className="primary" startIcon={<PlayIcon/>} onClick={()=>play(externalByDefault)}>{label}</Button>
        {alternate && <Button variant="outlined" onClick={()=>play(!externalByDefault)}>{externalByDefault?'Во встроенном плеере':'В другом плеере'}</Button>}
    </>,'mui-play-actions'),
    parts:(items,active,isSeason,choose)=>region(items.map(part=>
        <Chip key={part.url} component="button" type="button" clickable label={part.label}
            color={active===part.url?'primary':'default'} aria-pressed={active===part.url}
            data-episode={isSeason?undefined:part.url} onClick={()=>choose(part,isSeason)}/>),'wrap mui-parts'),
    settings:props=>region(<SettingsChoices {...props}/>,'mui-settings'),
    search:props=>region(<SearchForm {...props}/>,'mui-search')
};
