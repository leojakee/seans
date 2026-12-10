import {execFileSync} from 'node:child_process';

export const adb = (...args) => execFileSync(process.env.ADB || 'adb', args, {
  maxBuffer: 20 * 1024 * 1024, timeout: 30000,
});
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export const appId = process.env.SEANS_APP_ID || 'app.seans.cinema.home';

export async function webView() {
  let port;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const pid = adb('shell', 'pidof', appId).toString().trim().split(' ')[0];
      const sockets = adb('shell', 'cat', '/proc/net/unix').toString();
      const socket = 'webview_devtools_remote_' + pid;
      if (pid && sockets.includes('@' + socket)) {
        port = adb('forward', 'tcp:0', 'localabstract:' + socket).toString().trim();
        break;
      }
    } catch (_) {}
    await sleep(500);
  }
  if (!port) throw new Error('WebView CDP socket is unavailable. Install the debug APK and launch the app.');
  let ws;
  const close = () => {
    ws?.close();
    adb('forward', '--remove', 'tcp:' + port);
  };
  try {
    let page;
    for (let attempt = 0; attempt < 30 && !page; attempt++) {
      const list = await (await fetch('http://127.0.0.1:' + port + '/json', {signal: AbortSignal.timeout(5000)})).json();
      page = list.find(entry => entry.type === 'page' && entry.url.includes('appassets.androidplatform.net'));
      if (!page) await sleep(250);
    }
    if (!page) throw new Error('App WebView page is unavailable.');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  } catch (error) {
    close(); throw error;
  }
  const pending = new Map();
  let nextId = 0;
  ws.onmessage = event => {
    const result = JSON.parse(event.data);
    pending.get(result.id)?.(result);
    pending.delete(result.id);
  };
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id); reject(new Error('CDP timed out: ' + method));
      }, 15000);
      pending.set(id, result => {
        clearTimeout(timer);
        if (result.error) reject(new Error(result.error.message)); else resolve(result.result);
      });
      ws.send(JSON.stringify({id, method, params}));
    });
  }
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true})
      .catch(error => { throw new Error(error.message + ' while evaluating: ' + expression.slice(0, 140), {cause:error}); });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || expression);
    return result.result.value;
  }
  async function until(expression) {
    for (let attempt = 0; attempt < 40; attempt++) {
      if (await evaluate(expression)) return;
      await sleep(125);
    }
    throw new Error('Screen did not reach the expected state: ' + expression);
  }
  return {evaluate, send, until, close};
}
