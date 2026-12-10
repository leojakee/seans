// «Сеанс Видео» for site players. Runs in the site's page before its own scripts (document start).
// Collaps builds its player with VenomPlayer.make(options): the options carry the HLS and DASH
// addresses, the names of the voice-overs and the subtitles. They are handed to the app, which plays
// them in its own player. The site player itself is left untouched, so it still works if the app cannot.
(function(){
    if(window.__seansSiteHook)return;
    window.__seansSiteHook=true;
    function report(options){
        try{
            var source=options&&options.source||{}, list=options&&options.playlist, chosen=null;
            if(list&&list.seasons&&list.current){
                list.seasons.forEach(function(season){
                    if(String(season.season)!==String(list.current.season))return;
                    (season.episodes||[]).forEach(function(episode){
                        if(String(episode.episode)===String(list.current.episode))chosen=episode;
                    });
                });
            }
            var video=chosen||source;
            if(!video.hls&&!video.dash)return;
            SeansSite.found(JSON.stringify({hls:video.hls||'',dash:video.dash||'',
                audio:video.audio&&video.audio.names||[],cc:video.cc||[]}));
        }catch(e){}
    }
    var real;
    try{
        Object.defineProperty(window,'VenomPlayer',{configurable:true,
            get:function(){return real;},
            set:function(value){
                real=value&&(typeof value==='object'||typeof value==='function')?new Proxy(value,{get:function(target,key){
                    var field=Reflect.get(target,key);
                    if(key!=='make'||typeof field!=='function')return field;
                    return function(options){report(options);return field.apply(target,arguments);};
                }}):value;
            }});
    }catch(e){}
})();
