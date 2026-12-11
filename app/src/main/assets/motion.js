'use strict';
// «Сеанс» motion. Everything here moves only by transform and opacity, on layers of its own,
// so no button, list or text around it shifts while it plays. The TV keeps to short fades:
// weak TV boxes stutter on anything more, and the remote needs an instant response.
function motionQuiet(){
    return document.body.classList.contains('tv') || matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Press feedback: a soft wash spreads from the finger over the control. It is drawn on a fixed layer
// clipped to the control's shape, so the control itself keeps its size and nothing jumps.
const pressTargets='.card,.option,.primary,.secondary,.subtle,.danger,.chip,.bar-action,.nav-tab,.icon-button,.profile-row,.update-banner';
let pressLayer=null;
function releasePress(event){
    const layer=pressLayer;pressLayer=null;
    if(!layer)return;
    // A list or a sheet scrolled under the finger: its control moved away from the layer, so drop it at once.
    if(event && event.type==='scroll' && event.target!==document){layer.remove();return;}
    layer.classList.add('release');
    setTimeout(()=>layer.remove(),260);
}
document.addEventListener('pointerdown',event=>{
    if(event.button!==0 || !event.isPrimary || motionQuiet())return;
    let target=event.target.closest && event.target.closest(pressTargets);
    if(!target || target.disabled || target.closest('[inert]'))return;
    // A poster card ripples over the picture only; its caption stays plain text.
    if(target.classList.contains('card'))target=target.querySelector('.art') || target;
    releasePress();
    const r=target.getBoundingClientRect();
    if(!r.width || !r.height)return;
    const layer=document.createElement('div');
    layer.className='press-layer';layer.setAttribute('aria-hidden','true');
    const style=getComputedStyle(target);
    // On the page the layer sits in page coordinates and scrolls together with the control under the finger;
    // over a fixed bar or sheet it stays fixed like them.
    let fixed=false;
    for(let node=target;node && node!==document.body;node=node.parentElement)if(getComputedStyle(node).position==='fixed'){fixed=true;break;}
    if(fixed)layer.classList.add('fixed');
    const dx=fixed?0:window.scrollX, dy=fixed?0:window.scrollY;
    Object.assign(layer.style,{left:(r.left+dx)+'px',top:(r.top+dy)+'px',width:r.width+'px',height:r.height+'px',borderRadius:style.borderRadius});
    const size=Math.hypot(Math.max(event.clientX-r.left,r.right-event.clientX),Math.max(event.clientY-r.top,r.bottom-event.clientY))*2;
    const wave=document.createElement('span');
    Object.assign(wave.style,{width:size+'px',height:size+'px',left:(event.clientX-r.left-size/2)+'px',top:(event.clientY-r.top-size/2)+'px'});
    // The accent button gets a dark wash, everything else a light one.
    if(target.classList.contains('primary'))layer.classList.add('dark');
    layer.append(wave);document.body.append(layer);
    pressLayer=layer;
},{passive:true});
for(const type of ['pointerup','pointercancel','dragstart'])document.addEventListener(type,releasePress,{passive:true});
// A scroll means the finger was not pressing a button after all.
window.addEventListener('scroll',releasePress,{passive:true,capture:true});

// Closing a dialog: the sheet slides away instead of vanishing. A copy of it animates out while
// the real dialog is already closed, so focus, state and the next dialog are never delayed.
function dialogLeaves(veil){
    if(motionQuiet() || veil.hidden)return;
    const source=veil.querySelector('.modal');
    if(!source || !source.childElementCount)return;
    const ghost=veil.cloneNode(true);
    ghost.removeAttribute('id');
    for(const node of [ghost,...ghost.querySelectorAll('[id]')])node.removeAttribute('id');
    ghost.classList.add('veil-ghost');ghost.setAttribute('aria-hidden','true');ghost.inert=true;
    veil.before(ghost);
    const copy=ghost.querySelector('.modal');
    if(copy)copy.scrollTop=source.scrollTop;
    let done=false;
    const finish=()=>{if(!done){done=true;ghost.remove();}};
    ghost.addEventListener('animationend',event=>{if(event.target===ghost)finish();});
    setTimeout(finish,400);
}

// Pictures fade in as they arrive instead of popping in. Pictures already in the cache show at once.
function imageArrives(image){
    if(image.hidden || (image.complete && image.naturalWidth))return;
    image.classList.add('arriving');
    image.addEventListener('load',()=>{image.classList.replace('arriving','arrived');},{once:true});
    image.addEventListener('error',()=>image.classList.remove('arriving'),{once:true});
}
