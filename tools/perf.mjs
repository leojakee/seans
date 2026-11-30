// node tools/perf.mjs [метка] [--startup|--startup-only] [--repeat=3] — кадры WebView через CDP.
const args = process.argv.slice(2);
const label = args.find(arg => !arg.startsWith('--')) || 'run';
const startupOnly = args.includes('--startup-only');
const repeat = Number(args.find(arg => arg.startsWith('--repeat='))?.slice(9) || 1);
if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10) throw new Error('Use --repeat=1..10');
const list = await (await fetch(new URL('/json', process.env.SEANS_CDP || 'http://127.0.0.1:9222'))).json();
const page = list.find(p => p.type === 'page' && p.url.includes('appassets')) || list[0];
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let n = 0; const waits = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); waits.get(m.id)?.(m); waits.delete(m.id); };
const call = (method, params) => new Promise((resolve, reject) => {
  const id = ++n;
  waits.set(id, message => message.error ? reject(new Error(message.error.message)) : resolve(message.result));
  ws.send(JSON.stringify({id, method, params}));
});
const run = async expression => {
  const result = await call('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || expression);
  return result.result.value;
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

if (startupOnly || args.includes('--startup')) {
  await call('Page.enable', {});
  const probe = `(() => {
    const frames = [], tasks = [];
    let firstFrame = null, last = null;
    function frame(now) {
      if (last === null) firstFrame = +now.toFixed(1);
      else frames.push(+(now - last).toFixed(1));
      last = now;
      if (now < 3000) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    new PerformanceObserver(list => tasks.push(...list.getEntries().map(e => [Math.round(e.startTime), e.duration])))
      .observe({type: 'longtask', buffered: true});
    window.startupPerf = () => ({
      frames: frames.length, firstFrame, worstFrame: frames.length ? Math.max(...frames) : null,
      p95: frames.slice().sort((a, b) => a - b)[Math.ceil(frames.length * .95) - 1] ?? null,
      over20: frames.filter(ms => ms > 20).length, tasks: tasks.filter(([start]) => start < 3000),
      cards: document.querySelectorAll('.grid .card').length,
    });
  })()`;
  const {identifier} = await call('Page.addScriptToEvaluateOnNewDocument', {source: probe});
  for (let i = 1; i <= repeat; i++) {
    await call('Page.reload', {});
    await sleep(3800);
    console.log(label, 'startup', i, JSON.stringify(await run('startupPerf()')));
  }
  await call('Page.removeScriptToEvaluateOnNewDocument', {identifier});
}
const measure = (action, ms = 1500) => `new Promise(done=>{const t=[];let last=performance.now();const end=last+${ms};
  function f(now){t.push(now-last);last=now;if(now<end)requestAnimationFrame(f);else{const long=t.filter(x=>x>20);
  done({frames:t.length,avg:+(t.reduce((a,b)=>a+b,0)/t.length).toFixed(1),over20:long.length,worst:+Math.max(...t).toFixed(0)});}}
  requestAnimationFrame(f);${action};})`;
const steps = [
  ['home', "openSection('home')", "openSection('library')"],
  ['scroll-home', "window.scrollTo({top:1400,behavior:'smooth'})"],
  ['shelf-scroll', "document.querySelector('.grid.row')?.scrollTo({left:900,behavior:'smooth'})"],
  ['search', "window.scrollTo(0,0);openSection('search')"],
  ['library', "openSection('library')"],
  ['settings', "openSection('settings')"],
  ['dialog', "tilesDialog()"],
];
if (!startupOnly) {
  for (const [name, action, prepare] of steps) {
    if (prepare) { await run(prepare); await sleep(400); }
    console.log(label, name, JSON.stringify(await run(measure(action))));
    await sleep(600);
  }
  await run('closeDialog()');
}
ws.close();
