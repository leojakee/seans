// node tools/perf.mjs [метка] [--startup|--startup-only] [--repeat=3] [--fixture] — кадры WebView через CDP.
const args = process.argv.slice(2);
const fixture = args.includes('--fixture');
const label = args.find(arg => !arg.startsWith('--')) || 'run';
const startupOnly = fixture || args.includes('--startup-only');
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
  const timer = setTimeout(() => {
    waits.delete(id);
    reject(new Error('CDP timed out: ' + method));
  }, 20000);
  waits.set(id, message => {
    clearTimeout(timer);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });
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
    let firstFrame = null, last = null, finish;
    const complete = new Promise(resolve => finish = resolve);
    function frame(now) {
      if (last === null) firstFrame = +now.toFixed(1);
      else frames.push(+(now - last).toFixed(1));
      last = now;
      if (now - firstFrame < 3000) requestAnimationFrame(frame);
      else finish(true);
    }
    requestAnimationFrame(frame);
    new PerformanceObserver(list => tasks.push(...list.getEntries().map(e => [Math.round(e.startTime), e.duration])))
      .observe({type: 'longtask', buffered: true});
    window.startupPerf = async () => {
      let timer;
      const completed = await Promise.race([complete, new Promise(resolve => {
        timer = setTimeout(() => resolve(false), 10000);
      })]);
      clearTimeout(timer);
      return {
        completed, frames: frames.length, firstFrame, worstFrame: frames.length ? Math.max(...frames) : null,
        p95: frames.slice().sort((a, b) => a - b)[Math.ceil(frames.length * .95) - 1] ?? null,
        over20: frames.length ? frames.filter(ms => ms > 20).length : null,
        tasks: tasks.filter(([start]) => start <= last),
        cards: document.querySelectorAll('.grid .card').length,
        shelfPosters: document.querySelectorAll('.grid.row .art img[src]').length,
        imagesFetched: performance.getEntriesByType('resource').filter(entry => entry.initiatorType === 'img').length,
        fixture: window.perfFixtureSummary?.(),
      };
    };
  })()`;
  const {identifier} = await call('Page.addScriptToEvaluateOnNewDocument', {source: probe});
  for (let i = 1; i <= repeat; i++) {
    await run('delete window.startupPerf');
    await call('Page.reload', {});
    // Wait until inspection is running in the replacement document.
    let ready = false;
    for (let attempt = 0; !ready && attempt < 50; attempt++) {
      try { ready = await run('typeof startupPerf === "function"'); }
      catch (error) {
        if (!/context|navigat/i.test(error.message)) throw error;
      }
      if (!ready) await sleep(100);
    }
    if (!ready) throw new Error('Startup probe did not load');
    const result = await run('startupPerf()');
    if (fixture && !result.fixture?.calls) throw new Error('Install the debug APK with the catalogue fixture first');
    console.log(label, 'startup', i, JSON.stringify(result));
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
