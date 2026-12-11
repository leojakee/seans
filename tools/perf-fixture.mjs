// Build an asset overlay for a debug APK. No network or persistent profile writes.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
export function homeFixture() {
  const sites = ['https://rukino.ru', 'https://serzon.com', 'https://antenna-tv.com', 'https://kinonox.com'];
  const bundled = [...sites, 'https://gg.maxfilm3.link', 'https://www.lordtvserials.ru', 'https://w1.zona.im',
    'https://lordfilm.movie', 'https://lordfilm.legal', 'https://lordfilm.org', 'https://lordfilmlive.com'];
  const values = new Map([
    ['mode', 'tv'], ['disabledSites', JSON.stringify(bundled.filter(site => !sites.includes(site)))],
  ]);
  const {getItem, setItem} = Storage.prototype;
  Storage.prototype.getItem = function(key) {
    return this === localStorage ? values.get(key) ?? null : getItem.call(this, key);
  };
  Storage.prototype.setItem = function(key, value) {
    if (this === localStorage) values.set(key, String(value));
    else setItem.call(this, key, value);
  };

  // Put both below-the-fold shelves in view together to exercise competing requests.
  const NativeObserver = window.IntersectionObserver;
  window.IntersectionObserver = class extends NativeObserver {
    constructor(callback, options) { super(callback, options); this.notify = callback; }
    observe(node) {
      if (node.matches('.shelf-block')) setTimeout(() => {
        if (node.isConnected) this.notify([{isIntersecting:true}]);
      }, 30);
      else super.observe(node);
    }
  };

  const requests = new Map();
  let active = 0, peak = 0;
  function items(site, page) {
    return Array.from({length:40}, (_, index) => ({
      url: site + '/title/' + page + '/' + index,
      title: 'Карточка ' + sites.indexOf(site) + ' · ' + page + ' · ' + index,
      kind: page === 'series' ? 'Сериал' : 'Фильм',
      year: new Date().getFullYear(),
    }));
  }
  function request(id, method, raw) {
    const {mirror, page} = JSON.parse(raw);
    if (method === 'list') {
      const key = mirror + (page || '');
      requests.set(key, (requests.get(key) || 0) + 1);
      peak = Math.max(peak, ++active);
      setTimeout(() => {
        active--;
        const data = {root:mirror, items:items(mirror,page || 'home'), categories:{Фильмы:'movies',Сериалы:'series'}};
        window.reply(id, '', JSON.stringify(data), '');
      }, 140);
      return;
    }
    const data = method === 'startupProfile' ? {history:[],catalogEnabled:false} : {newer:false};
    setTimeout(() => window.reply(id, '', JSON.stringify(data), ''), 30);
  }
  const bridge = {request, mirror:() => sites[0], tmdbEnabled:() => false, setMirror:() => {}, layout:() => {},
    takeLaunch:() => '', betaUpdates:() => false, logUiError:() => {}};
  window.perfFixtureBridge = bridge;
  window.perfFixtureSummary = () => ({
    calls:[...requests.values()].reduce((sum,count) => sum + count, 0),
    duplicate:[...requests.values()].reduce((sum,count) => sum + count - 1, 0),
    peak,
  });
}


const [project, overlay] = process.argv.slice(2);
if (!project || !overlay) throw new Error('Use node tools/perf-fixture.mjs <project> <overlay-directory>');
const source = resolve(project, 'app/src/main/assets');
const destination = resolve(overlay);
if (source === destination) throw new Error('Use a separate overlay directory');
await mkdir(destination, {recursive:true});
for (const name of ['chrome.js', 'cinema.js', 'feed.js', 'playback.js', 'profile.js', 'search.js', 'series-source.js', 'sources.js']) {
  const script = await readFile(join(source,name),'utf8');
  const setup = name === 'chrome.js' ? '(' + homeFixture.toString() + ')();\n' : '';
  const replay = script.replace(/\bCinema(?=\.)/g, 'window.perfFixtureBridge');
  await writeFile(join(destination,name), setup + replay);
}
