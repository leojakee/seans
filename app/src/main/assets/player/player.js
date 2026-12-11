/*
 * Интерфейс плеера «Сеанса» поверх ExoPlayer.
 *
 * Перенос плеера AnixApp: логика жестов, панелей и перемотки взята из
 * src/views/Watch.mobile/page.svelte (телефон) и src/views/Watch.tv/page.svelte (ТВ),
 * подсказка «Продолжить с …» — из src/views/Watch/components/ResumePrompt.svelte.
 * Svelte-компоненты переписаны на обычный JS: видео играет нативный ExoPlayer,
 * сюда приходит только его состояние (SeansPlayer.state) и уходят команды (Native.command).
 * Required Notice: Copyright Maks1mio (https://github.com/Maks1mio/anixapp)
 * Лицензия: PolyForm Noncommercial 1.0.0, см. LICENSE-anixapp.md.
 * Иконки: Lucide (ISC), https://lucide.dev.
 */
(function () {
  'use strict';
  var Native = window.Native;
  var ICONS = {
    back:"<path d=\"m12 19-7-7 7-7\" /><path d=\"M19 12H5\" />",
    play:"<path d=\"M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z\" />",
    pause:"<rect x=\"14\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\" /><rect x=\"5\" y=\"3\" width=\"5\" height=\"18\" rx=\"1\" />",
    settings:"<path d=\"M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915\" /><circle cx=\"12\" cy=\"12\" r=\"3\" />",
    prev:"<path d=\"M17.971 4.285A2 2 0 0 1 21 6v12a2 2 0 0 1-3.029 1.715l-9.997-5.998a2 2 0 0 1-.003-3.432z\" /><path d=\"M3 20V4\" />",
    next:"<path d=\"M21 4v16\" /><path d=\"M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z\" />",
    ccw:"<path d=\"M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8\" /><path d=\"M3 3v5h5\" />",
    cw:"<path d=\"M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8\" /><path d=\"M21 3v5h-5\" />",
    gauge:"<path d=\"m12 14 4-4\" /><path d=\"M3.34 19a10 10 0 1 1 17.32 0\" />",
    lock:"<rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\" /><path d=\"M7 11V7a5 5 0 0 1 10 0v4\" />",
    unlock:"<rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\" /><path d=\"M7 11V7a5 5 0 0 1 9.9-1\" />",
    vol:"<path d=\"M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z\" /><path d=\"M16 9a5 5 0 0 1 0 6\" /><path d=\"M19.364 18.364a9 9 0 0 0 0-12.728\" />",
    mute:"<path d=\"M11 4.702a.7.7 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.7.7 0 0 0 11 19.298z\" /><path d=\"m16.5 14.5 5-5\" /><path d=\"m16.5 9.5 5 5\" />",
    sun:"<circle cx=\"12\" cy=\"12\" r=\"4\" /><path d=\"M12 2v2\" /><path d=\"M12 20v2\" /><path d=\"m4.93 4.93 1.41 1.41\" /><path d=\"m17.66 17.66 1.41 1.41\" /><path d=\"M2 12h2\" /><path d=\"M20 12h2\" /><path d=\"m6.34 17.66-1.41 1.41\" /><path d=\"m19.07 4.93-1.41 1.41\" />",
    x:"<path d=\"M18 6 6 18\" /><path d=\"m6 6 12 12\" />",
    check:"<path d=\"M20 6 9 17l-5-5\" />",
    fwd:"<path d=\"m6 17 5-5-5-5\" /><path d=\"m13 17 5-5-5-5\" />",
    film:"<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" /><path d=\"M7 3v18\" /><path d=\"M3 7.5h4\" /><path d=\"M3 12h18\" /><path d=\"M3 16.5h4\" /><path d=\"M17 3v18\" /><path d=\"M17 7.5h4\" /><path d=\"M17 16.5h4\" />",
    right:"<path d=\"m9 18 6-6-6-6\" />",
    subs:"<rect width=\"18\" height=\"14\" x=\"3\" y=\"5\" rx=\"2\" ry=\"2\" /><path d=\"M7 15h4m4 0h2M7 11h2m4 0h4\" />",
    voice:"<path d=\"M2 10v3\" /><path d=\"M6 6v11\" /><path d=\"M10 3v18\" /><path d=\"M14 8v7\" /><path d=\"M18 5v13\" /><path d=\"M22 10v3\" />",
    folder:"<path d=\"m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2\" />",
    source:"<path d=\"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z\" /><path d=\"M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12\" /><path d=\"M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17\" />",
    download:"<path d=\"M12 15V3\" /><path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\" /><path d=\"m7 10 5 5 5-5\" />",
    retry:"<path d=\"M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8\" /><path d=\"M21 3v5h-5\" /><path d=\"M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16\" /><path d=\"M8 16H3v5\" />",
  };
  const FILLED = { play: 1, pause: 1 };
  function icon(name, size) {
    const fill = FILLED[name] ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" ' + fill + ' aria-hidden="true">' + ICONS[name] + '</svg>';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }
  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const s = Math.floor(sec % 60), m = Math.floor((sec / 60) % 60), hr = Math.floor(sec / 3600);
    const pad = (n) => String(n).padStart(2, '0');
    return hr > 0 ? hr + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
  }
  function call(name, arg) { try { Native.command(name, arg == null ? '' : String(arg)); } catch (e) { /* closed */ } }
  function readJson(fn, fallback) { try { return JSON.parse(fn()); } catch (e) { return fallback; } }

  const cfg = readJson(() => Native.config(), {});
  const TV = cfg.mode === 'tv';
  const RATE_OPTIONS = TV ? [0.5, 0.75, 1, 1.25, 1.5] : [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const SEEK_STEP = 10;
  const SKIP_STEP = cfg.skip || 85;

  // Состояние ExoPlayer: секунды, как у <video> в AnixApp.
  const st = { pos: 0, dur: 0, buf: 0, playing: false, buffering: true, rate: 1, ready: false };
  let firstFrame = false;
  let error = null;
  let resumePrompt = cfg.resume && cfg.resume.pos > 0 ? { position: cfg.resume.pos, duration: cfg.resume.dur } : null;
  let next = null; // отсчёт до следующей серии: { left, auto, timer }
  // «Следующая серия» встаёт за NEXT_LEAD секунд до конца серии и считает время до её конца.
  // «Нет» убирает окно до конца этой серии; перемотка назад, за пределы титров, снова его разрешает.
  const NEXT_LEAD = 30;
  let nextDismissed = false;
  let tracks = { quality: { options: [], current: 0 }, audio: [], text: [] };

  function paused() { return !st.playing; }
  function rateLabel() { return st.rate === 1 ? '1×' : String(st.rate).replace('.', ',') + '×'; }
  function qualityShort() {
    const q = tracks.quality;
    return q.current > 0 ? q.current + 'p' : 'Авто';
  }
  function audioName() {
    const on = tracks.audio.find((a) => a.on);
    return on ? on.name : (tracks.audio.length ? 'Дорожка' : 'Одна дорожка');
  }
  function refreshTracks() { tracks = readJson(() => Native.tracks(), tracks); }

  function togglePlay() {
    if (resumePrompt) { acceptResume(); return; }
    if (next && !next.auto) { cancelNext(); }
    call(st.playing ? 'pause' : 'play');
    st.playing = !st.playing;
    ui.sync();
  }
  function seekTo(t) {
    if (!(st.dur > 0)) return;
    t = Math.max(0, Math.min(st.dur - 0.1, t));
    call('seek', Math.round(t * 1000));
    st.pos = t;
    if (resumePrompt) { resumePrompt = null; call('play'); st.playing = true; }
    if (next) cancelNext();
    ui.sync();
  }
  function seekBy(sec) { seekTo(st.pos + sec); }
  function setRate(r) { st.rate = r; call('rate', r); ui.sync(); }
  function acceptResume() { resumePrompt = null; call('resume', 'continue'); st.playing = true; ui.sync(); }
  function declineResume() { resumePrompt = null; call('resume', 'restart'); st.pos = 0; st.playing = true; ui.sync(); }

  // ── Следующая серия ─────────────────────────────────────────────────────────────
  // Окно встаёт у конца серии (watchNext) и считает до её конца. Если длительность неизвестна
  // или серия короткая, после конца остаётся прежний отсчёт в 5 секунд (startNext).
  function watchNext() {
    if (!cfg.hasNext || error || resumePrompt || !(st.dur > 120)) return;
    const left = Math.max(0, Math.ceil(st.dur - st.pos));
    if (left > NEXT_LEAD + 5) {
      nextDismissed = false;
      if (next && next.auto) cancelNext();
      return;
    }
    if (nextDismissed) return;
    if (next && next.auto) { if (next.left !== left) { next.left = left; ui.nextTick(); } return; }
    if (!next && left <= NEXT_LEAD && left > 0 && firstFrame) { next = { left, auto: true, timer: 0 }; ui.sync(); }
  }
  function dismissNext() { nextDismissed = true; cancelNext(); }
  function startNext() {
    if (!cfg.hasNext || next || nextDismissed) return;
    next = { left: 5, timer: 0 };
    const tick = () => {
      if (!next) return;
      if (next.left <= 0) { call('next'); return; }
      ui.sync();
      next.left -= 1;
      next.timer = window.setTimeout(tick, 1000);
    };
    tick();
  }
  function cancelNext() { if (!next) return; window.clearTimeout(next.timer); next = null; ui.sync(); }
  function goNext() { if (next) window.clearTimeout(next.timer); next = null; call('next'); }
  function goPrev() { if (next) window.clearTimeout(next.timer); next = null; call('prev'); }

  // Центр плеера: пауза всегда посередине. Слева «Предыдущая», справа «Следующая»;
  // если есть только одна из них, на месте второй — пустое место того же размера.
  function sideButton(kind, cls, size) {
    const has = kind === 'prev' ? cfg.hasPrev : cfg.hasNext;
    if (!cfg.hasPrev && !cfg.hasNext) return '';
    if (!has) return `<span class="${cls} ${cls}--gap" aria-hidden="true"></span>`;
    return `<button type="button" class="${cls}" data-act="${kind}" aria-label="${kind === 'prev' ? 'Предыдущая серия' : 'Следующая серия'}">${icon(kind, size)}</button>`;
  }

  // Полноэкранное окно поверх видео: затемнённый фон, фокус пульта сразу на «Смотреть».
  // Число секунд меняется отдельно (setNextLeft), разметка не пересоздаётся — фокус не теряется.
  function nextModalHtml(go, no) {
    return `<div class="seans-next-modal" role="dialog" aria-modal="true" aria-label="Следующая серия"><div class="seans-next-card"><span class="seans-next-kicker">Следующая серия</span><strong class="seans-next-title">Начнётся через <b data-next-left></b> с</strong><div class="seans-next-actions"><button type="button" class="${go} seans-next-go" data-act="next">Смотреть</button><button type="button" class="${no}" data-act="cancel-next">Нет</button></div></div></div>`;
  }
  function renderNext(slotEl, go, no) {
    if (!next || error) { if (slotEl.firstChild) { slotEl.innerHTML = ''; return 'closed'; } return ''; }
    let opened = '';
    if (!slotEl.firstChild) { slotEl.innerHTML = nextModalHtml(go, no); opened = 'opened'; }
    const left = slotEl.querySelector('[data-next-left]');
    if (left) left.textContent = String(next.left);
    return opened;
  }

  // ── Мост из Java ────────────────────────────────────────────────────────────────
  window.SeansPlayer = {
    state(s) {
      st.pos = s.pos / 1000; st.dur = s.dur > 0 ? s.dur / 1000 : 0; st.buf = s.buf / 1000;
      st.playing = !!s.playing; st.buffering = !!s.buffering; st.rate = s.rate || 1; st.ready = !!s.ready;
      if (!boosted) ui.tick();
      watchNext();
    },
    event(type, data) {
      if (type === 'firstFrame') { if (!firstFrame) { firstFrame = true; ui.firstFrame(); } return; }
      if (type === 'tracks') { refreshTracks(); ui.sync(); return; }
      if (type === 'error') { error = data; ui.sync(); return; }
      if (type === 'ended') {
        if (cfg.hasNext && next && next.auto) { goNext(); return; }
        if (cfg.hasNext) startNext();
        ui.ended(); return;
      }
      if (type === 'media') { ui.media(data); return; }
      // Переход на соседнюю серию: плеер не закрывается, а показывает загрузку, пока готовится серия.
      if (type === 'switching') {
        firstFrame = false; error = null; resumePrompt = null;
        if (next) { window.clearTimeout(next.timer); next = null; }
        ui.switching((data && data.text) || 'Загружаем серию…');
        return;
      }
    },
    back() { return ui.back(); },
  };

  let boosted = false;

  // ═══ Телефон: AnixApp Watch.mobile ═══════════════════════════════════════════════
  function phoneShell() {
    const HIDE_MS = 3500;
    const DOUBLE_TAP_MS = 280;
    const LONG_PRESS_MS = 450;
    const GESTURE_EDGE_DEAD_ZONE_PX = 28;
    const CHROME_ARM_MS = 350;

    let controlsVisible = true;
    let chromeArmed = true;
    let locked = false;
    let sheet = null;
    let hideTimer = 0, armTimer = 0, hudTimer = 0, tapSeekTimer = 0;
    let gesture = 'none';
    let scrubTime = 0;
    let timelineDragging = false;
    let tapSeek = null;
    let hudKind = null;
    let volume = 100, brightness = 1, volumeMax = 15, lastVolumeIndex = -1;

    const root = h('<div class="mw" role="application" aria-label="Плеер"></div>');
    root.innerHTML = `
      <div class="mw__stage"></div>
      <div class="mw__gestures" role="presentation"></div>
      <div data-slot="ripple"></div>
      <div data-slot="boost"></div>
      <div data-slot="seekpill"></div>
      <div data-slot="hud"></div>
      <div data-slot="buffer"></div>
      <div class="mw__loading" role="status">
        ${cfg.poster ? `<div class="mw__loading-art" aria-hidden="true"><img src="${esc(cfg.poster)}" alt="" decoding="async"><div class="mw__loading-scrim"></div></div>` : ''}
        <div class="mw__loading-main">
          <p class="mw__loading-title">${esc(cfg.title)}</p>
          ${cfg.subtitle ? `<p class="mw__loading-meta">${esc(cfg.subtitle)}</p>` : ''}
          <div class="mw__loading-status"><span class="mw__spinner" aria-hidden="true"></span><span class="mw__loading-sub">Загружаем видео…</span></div>
        </div>
      </div>
      <div data-slot="error"></div>
      <div data-slot="resume"></div>
      <div data-slot="next"></div>
      <div data-slot="unlock"></div>
      <div class="mw__chrome">
        <header class="mw__top">
          <button type="button" class="mw__icon" data-act="back" aria-label="Назад">${icon('back', 24)}</button>
          <div class="mw__titles"><h1>${esc(cfg.title)}</h1><p>${esc(cfg.subtitle || '')}</p></div>
          <button type="button" class="mw__icon" data-act="lock" aria-label="Заблокировать экран">${icon('lock', 22)}</button>
          <button type="button" class="mw__icon" data-act="settings" aria-label="Настройки">${icon('settings', 22)}</button>
        </header>
        <div class="mw__center">
          ${sideButton('prev', 'mw__round', 26)}
          <button type="button" class="mw__round mw__round--seek" data-act="rew" aria-label="Назад на ${SEEK_STEP} с">${icon('ccw', 28)}<small>${SEEK_STEP}</small></button>
          <button type="button" class="mw__round mw__round--play" data-act="play" aria-label="Пауза"></button>
          <button type="button" class="mw__round mw__round--seek" data-act="ffw" aria-label="Вперёд на ${SEEK_STEP} с">${icon('cw', 28)}<small>${SEEK_STEP}</small></button>
          ${sideButton('next', 'mw__round', 26)}
        </div>
        <footer class="mw__bottom">
          <div class="mw__timeline">
            <span class="mw__time" data-slot="time">0:00</span>
            <div class="mw__track-hit" role="slider" tabindex="0" aria-label="Позиция воспроизведения">
              <div class="mw__track">
                <div class="mw__track-buffered"></div>
                <div class="mw__track-played"></div>
                <div class="mw__thumb"><span class="mw__bubble" hidden></span></div>
              </div>
            </div>
            <span class="mw__time mw__time--muted" data-slot="duration">0:00</span>
          </div>
          <div class="mw__dock">
            ${cfg.sourceAction ? `<button type="button" class="mw__chip" data-act="source">${icon(cfg.sourceAction === 'Раздача' ? 'folder' : 'source', 20)}<span>${esc(cfg.sourceAction)}</span></button>` : ''}
            <button type="button" class="mw__chip" data-act="skip" aria-label="Вперёд на ${SKIP_STEP} с">${icon('fwd', 20)}<span>+${SKIP_STEP} с</span></button>
            <span class="mw__dock-gap"></span>
            ${cfg.savable ? `<button type="button" class="mw__chip" data-act="download">${icon('download', 20)}<span>Скачать</span></button>` : ''}
            <button type="button" class="mw__icon mw__dock-icon" data-act="audio" aria-label="Озвучка и субтитры">${icon('voice', 22)}</button>
            <button type="button" class="mw__chip" data-act="settings">${icon('gauge', 20)}<span data-slot="rateq">1× · Авто</span></button>
            ${cfg.hasNext ? `<button type="button" class="mw__chip mw__chip--accent" data-act="next"><span>Следующая</span>${icon('next', 18)}</button>` : ''}
          </div>
        </footer>
      </div>
      <div data-slot="sheet"></div>`;
    document.body.appendChild(root);

    const el = {
      gestures: $('.mw__gestures', root), loading: $('.mw__loading', root), chrome: $('.mw__chrome', root),
      play: $('[data-act="play"]', root), time: $('[data-slot="time"]', root), duration: $('[data-slot="duration"]', root),
      hit: $('.mw__track-hit', root), track: $('.mw__track', root), buffered: $('.mw__track-buffered', root),
      played: $('.mw__track-played', root), thumb: $('.mw__thumb', root), bubble: $('.mw__bubble', root),
      rateq: $('[data-slot="rateq"]', root),
    };
    const slot = (name) => $('[data-slot="' + name + '"]', root);
    function fill(name, html) { const s = slot(name); if (s.innerHTML !== html) s.innerHTML = html; }

    // ── Панели ─────────────────────────────────────────────────────────────────
    function scheduleHide() {
      if (hideTimer) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        hideTimer = 0;
        if (paused() || sheet || timelineDragging || !firstFrame || error || resumePrompt) return;
        setControls(false);
      }, HIDE_MS);
    }
    function setControls(v) {
      if (controlsVisible === v) return;
      controlsVisible = v;
      if (armTimer) window.clearTimeout(armTimer);
      // Кнопки панели оживают не сразу: касание, которое показало панель, не должно нажать кнопку под пальцем.
      if (v) { chromeArmed = false; armTimer = window.setTimeout(() => { chromeArmed = true; render(); }, CHROME_ARM_MS); }
      else chromeArmed = false;
      render();
    }
    function showControls() { setControls(true); scheduleHide(); }
    function toggleControls() {
      if (controlsVisible) { setControls(false); if (hideTimer) window.clearTimeout(hideTimer); }
      else showControls();
    }
    function openSheet(next) {
      refreshTracks();
      sheet = next;
      setControls(true);
      if (hideTimer) window.clearTimeout(hideTimer);
      render();
    }
    function closeSheet() { sheet = null; render(); showControls(); }

    // ── Громкость и яркость: системные, как AnixApp на Android ──────────────────
    function refreshLevels() {
      const l = readJson(() => Native.levels(), null);
      if (!l) return;
      volumeMax = l.max || 15;
      if (gesture !== 'volume') { lastVolumeIndex = l.volume; volume = Math.round((l.volume / volumeMax) * 100); }
      if (gesture !== 'brightness') brightness = Math.max(0.02, Math.min(1, l.brightness));
    }
    function applyVolume() {
      const index = Math.round((volume / 100) * volumeMax);
      if (index !== lastVolumeIndex) { lastVolumeIndex = index; call('volume', index); }
    }
    // Индикатор громкости/яркости стоит на стороне, противоположной пальцу, и не гаснет,
    // пока палец на экране; после отпускания держится ещё HUD_LINGER_MS.
    const HUD_LINGER_MS = 800;
    let hudSide = 'left';
    function showHud(kind) {
      hudKind = kind;
      if (hudTimer) { window.clearTimeout(hudTimer); hudTimer = 0; }
      drawHud();
    }
    function releaseHud() {
      if (!hudKind) return;
      if (hudTimer) window.clearTimeout(hudTimer);
      hudTimer = window.setTimeout(() => { hudTimer = 0; hudKind = null; drawHud(); }, HUD_LINGER_MS);
    }
    function drawHud() {
      const s = slot('hud');
      if (!hudKind) { if (s.firstChild) s.innerHTML = ''; return; }
      const level = hudKind === 'brightness' ? brightness * 100 : volume;
      const iconName = hudKind === 'brightness' ? 'sun' : volume > 0 ? 'vol' : 'mute';
      const key = hudKind + ':' + hudSide + ':' + iconName;
      let box = s.firstChild;
      if (!box || box.dataset.key !== key) {
        // первый показ — с проявлением, смена иконки/стороны — без мигания
        const fade = !box ? ' mw-fade' : '';
        s.innerHTML = `<div class="mw__hud mw__hud--${hudSide}${fade}" data-key="${key}"><span class="mw__hud-icon">${icon(iconName, 20)}</span><span class="mw__hud-bar"><i></i></span><b class="mw__hud-value"></b></div>`;
        box = s.firstChild;
      }
      box.querySelector('i').style.height = level + '%';
      box.querySelector('.mw__hud-value').textContent = Math.round(level);
    }

    // ── Жесты по видео ─────────────────────────────────────────────────────────
    let pStartX = 0, pStartY = 0, pStartTime = 0, pStartValue = 0, pZone = 0;
    let longPressTimer = 0, lastTapAt = 0, lastTapZone = 0, controlsBeforeTap = true, activePointer = null;
    let pBlockVertical = false, pBlockHorizontal = false, pSuppressed = false;

    function readSafeInsets() {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;' +
        'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const insets = { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0, bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
      probe.remove();
      return insets;
    }

    el.gestures.addEventListener('pointerdown', (e) => {
      if (activePointer != null || !firstFrame || error) return;
      activePointer = e.pointerId;
      el.gestures.setPointerCapture(e.pointerId);
      const w = window.innerWidth, hgt = window.innerHeight;
      pStartX = e.clientX; pStartY = e.clientY;
      pZone = e.clientX < w / 3 ? -1 : e.clientX > (w * 2) / 3 ? 1 : 0;
      const inset = readSafeInsets();
      pBlockVertical = e.clientY < inset.top + GESTURE_EDGE_DEAD_ZONE_PX || e.clientY > hgt - inset.bottom - GESTURE_EDGE_DEAD_ZONE_PX;
      pBlockHorizontal = e.clientX < inset.left + GESTURE_EDGE_DEAD_ZONE_PX || e.clientX > w - inset.right - GESTURE_EDGE_DEAD_ZONE_PX;
      pSuppressed = false;
      gesture = 'none';
      refreshLevels();
      if (locked) return;
      longPressTimer = window.setTimeout(() => {
        longPressTimer = 0;
        if (gesture !== 'none' || paused()) return;
        boosted = true;
        call('rate', 2);
        render();
      }, LONG_PRESS_MS);
    });

    el.gestures.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activePointer || locked || boosted || pSuppressed) return;
      const dx = e.clientX - pStartX, dy = e.clientY - pStartY;
      if (gesture === 'none') {
        if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
        if (longPressTimer) window.clearTimeout(longPressTimer);
        longPressTimer = 0;
        const horizontal = Math.abs(dx) > Math.abs(dy);
        if (horizontal ? pBlockHorizontal : pBlockVertical) { pSuppressed = true; return; }
        if (horizontal) {
          if (!(st.dur > 0)) return;
          gesture = 'seek';
          pStartTime = st.pos;
          scrubTime = st.pos;
          setControls(true);
        } else {
          gesture = pStartX > window.innerWidth / 2 ? 'volume' : 'brightness';
          pStartValue = gesture === 'volume' ? volume : brightness;
          hudSide = pStartX > window.innerWidth / 2 ? 'left' : 'right';
          render(); // панели гаснут на время жеста
        }
      }
      if (gesture === 'seek') {
        // вся ширина экрана ≈ 90 с: точно и без «улёта» на длинных сериях
        scrubTime = Math.max(0, Math.min(st.dur, pStartTime + (dx / window.innerWidth) * 90));
        render();
      } else if (gesture === 'volume') {
        volume = Math.round(Math.max(0, Math.min(100, pStartValue - (dy / (window.innerHeight * 0.7)) * 100)));
        applyVolume();
        showHud('volume');
      } else if (gesture === 'brightness') {
        brightness = Math.max(0.02, Math.min(1, pStartValue - dy / (window.innerHeight * 0.7)));
        call('brightness', brightness.toFixed(3));
        showHud('brightness');
      }
    });

    el.gestures.addEventListener('pointerup', (e) => {
      if (e.pointerId !== activePointer) return;
      activePointer = null;
      if (longPressTimer) window.clearTimeout(longPressTimer);
      longPressTimer = 0;
      if (boosted) { boosted = false; call('rate', st.rate); render(); return; }
      if (pSuppressed) { pSuppressed = false; return; }
      if (gesture === 'seek') { seekTo(scrubTime); gesture = 'none'; showControls(); return; }
      if (gesture === 'volume' || gesture === 'brightness') { gesture = 'none'; releaseHud(); render(); return; }
      if (locked) { toggleControls(); return; }
      onTap();
    });

    el.gestures.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== activePointer) return;
      activePointer = null;
      if (longPressTimer) window.clearTimeout(longPressTimer);
      if (boosted) call('rate', st.rate);
      boosted = false;
      gesture = 'none';
      releaseHud();
      render();
    });

    function onTap() {
      const now = Date.now();
      const isDouble = now - lastTapAt < DOUBLE_TAP_MS && pZone !== 0 && pZone === lastTapZone;
      const continuing = tapSeek && tapSeek.side === pZone && pZone !== 0;
      if (isDouble || continuing) {
        // двойное касание по краю — перемотка; панели остаются как были до первого касания
        setControls(controlsBeforeTap);
        const side = pZone;
        const total = (tapSeek && tapSeek.side === side ? tapSeek.total : 0) + SEEK_STEP;
        tapSeek = { side, total };
        seekBy(side * SEEK_STEP);
        if (tapSeekTimer) window.clearTimeout(tapSeekTimer);
        tapSeekTimer = window.setTimeout(() => { tapSeek = null; render(); }, 650);
        lastTapAt = now;
        render();
        return;
      }
      controlsBeforeTap = controlsVisible;
      lastTapAt = now;
      lastTapZone = pZone;
      toggleControls();
    }

    // ── Полоса перемотки ───────────────────────────────────────────────────────
    function timeAtClientX(x) {
      const rect = el.track.getBoundingClientRect();
      if (!(rect.width > 0) || !(st.dur > 0)) return st.pos;
      return Math.max(0, Math.min(1, (x - rect.left) / rect.width)) * st.dur;
    }
    el.hit.addEventListener('pointerdown', (e) => {
      if (!(st.dur > 0)) return;
      el.hit.setPointerCapture(e.pointerId);
      timelineDragging = true;
      scrubTime = timeAtClientX(e.clientX);
      if (hideTimer) window.clearTimeout(hideTimer);
      render();
    });
    el.hit.addEventListener('pointermove', (e) => { if (timelineDragging) { scrubTime = timeAtClientX(e.clientX); render(); } });
    const trackUp = () => { if (!timelineDragging) return; timelineDragging = false; seekTo(scrubTime); showControls(); };
    el.hit.addEventListener('pointerup', trackUp);
    el.hit.addEventListener('pointercancel', trackUp);

    // ── Кнопки ─────────────────────────────────────────────────────────────────
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      const act = b.getAttribute('data-act');
      const arg = b.getAttribute('data-arg');
      switch (act) {
        case 'back': call('back'); break;
        case 'lock': locked = true; setControls(false); break;
        case 'unlock': locked = false; showControls(); break;
        case 'settings': openSheet('settings'); break;
        case 'audio': openSheet('tracks'); break;
        case 'close-sheet': closeSheet(); break;
        case 'play': togglePlay(); showControls(); break;
        case 'rew': seekBy(-SEEK_STEP); showControls(); break;
        case 'ffw': seekBy(SEEK_STEP); showControls(); break;
        case 'skip': seekBy(SKIP_STEP); showControls(); break;
        case 'next': goNext(); break;
        case 'prev': goPrev(); break;
        case 'cancel-next': dismissNext(); showControls(); break;
        case 'source': call('source'); break;
        case 'download': call('download'); break;
        case 'rate': setRate(Number(arg)); render(); break;
        case 'quality': call('quality', arg); tracks.quality.current = Number(arg); render(); break;
        case 'track-audio': call('audio', arg); break;
        case 'track-text': call('text', arg); break;
        case 'resume': acceptResume(); showControls(); break;
        case 'restart': declineResume(); showControls(); break;
        case 'error': call(arg); break;
      }
    });

    // ── Отрисовка ──────────────────────────────────────────────────────────────
    function sheetHtml() {
      if (!sheet) return '';
      const rows = (list, kind, offLabel) => {
        let out = '';
        if (offLabel) {
          const on = !list.some((t) => t.on);
          out += `<button type="button" class="mw__row${on ? ' mw__row--on' : ''}" data-act="${kind}" data-arg="-1"><span class="mw__row-text">${offLabel}</span>${on ? `<span class="mw__row-check">${icon('check', 18)}</span>` : ''}</button>`;
        }
        list.forEach((t, i) => {
          out += `<button type="button" class="mw__row${t.on ? ' mw__row--on' : ''}" data-act="${kind}" data-arg="${i}"><span class="mw__row-text">${esc(t.name)}</span>${t.on ? `<span class="mw__row-check">${icon('check', 18)}</span>` : ''}</button>`;
        });
        return out;
      };
      let body = '';
      if (sheet === 'tracks') {
        body += '<h3 class="mw__sheet-label">Озвучка</h3>';
        body += tracks.audio.length ? rows(tracks.audio, 'track-audio') : '<p class="mw__empty">Плеер пока не сообщил о дорожках</p>';
        if (tracks.text.length) body += '<h3 class="mw__sheet-label">Субтитры</h3>' + rows(tracks.text, 'track-text', 'Выключены');
      } else {
        body += `<button type="button" class="mw__row mw__row--link" data-act="audio"><span class="mw__row-icon">${icon('voice', 20)}</span><span class="mw__row-text"><b>Озвучка и субтитры</b><small>${esc(tracks.audio.length ? audioName() : 'Одна дорожка')}</small></span><span class="mw__row-check">${icon('right', 18)}</span></button>`;
        body += '<h3 class="mw__sheet-label">Скорость</h3><div class="mw__chips">';
        RATE_OPTIONS.forEach((r) => { body += `<button type="button" class="mw__opt${st.rate === r ? ' mw__opt--on' : ''}" data-act="rate" data-arg="${r}">${r === 1 ? 'Обычная' : String(r).replace('.', ',') + '×'}</button>`; });
        body += '</div>';
        if (tracks.quality.options.length) {
          body += '<h3 class="mw__sheet-label">Качество</h3>';
          tracks.quality.options.forEach((q) => {
            const on = tracks.quality.current === q.id;
            body += `<button type="button" class="mw__row${on ? ' mw__row--on' : ''}" data-act="quality" data-arg="${q.id}"><span class="mw__row-text">${esc(q.label)}</span>${on ? `<span class="mw__row-check">${icon('check', 18)}</span>` : ''}</button>`;
          });
        }
        body += '<p class="mw__hint">Касание — показать панель · двойное касание по краю — ±' + SEEK_STEP + ' с · свайп по горизонтали — перемотка · свайп справа — громкость, слева — яркость · удержание — 2×</p>';
      }
      const title = sheet === 'tracks' ? 'Озвучка и субтитры' : 'Настройки';
      return `<button type="button" class="mw__scrim" aria-label="Закрыть" data-act="close-sheet"></button>
        <aside class="mw__sheet" role="dialog" aria-modal="true" aria-label="${title}">
          <header class="mw__sheet-head"><h2>${title}</h2><button type="button" class="mw__icon" data-act="close-sheet" aria-label="Закрыть">${icon('x', 22)}</button></header>
          <div class="mw__sheet-body">${body}</div>
        </aside>`;
    }

    let sheetKey = '';
    function render() {
      const ready = firstFrame && !error;
      root.classList.toggle('mw--hidden', !controlsVisible && !sheet);
      el.loading.hidden = firstFrame || !!error;
      el.chrome.hidden = locked || !(ready || error);
      el.chrome.classList.toggle('mw__chrome--off', !controlsVisible || gesture === 'volume' || gesture === 'brightness');
      el.chrome.classList.toggle('mw__chrome--inert', !chromeArmed);
      $('.mw__center', root).hidden = !ready || !!resumePrompt;
      $('.mw__bottom', root).hidden = !ready;
      el.gestures.hidden = !ready;
      el.play.innerHTML = icon(paused() ? 'play' : 'pause', 38);
      el.play.setAttribute('aria-label', paused() ? 'Воспроизвести' : 'Пауза');
      el.rateq.textContent = rateLabel() + ' · ' + qualityShort();

      fill('ripple', tapSeek ? `<div class="mw__ripple${tapSeek.side > 0 ? ' mw__ripple--right' : ''}" aria-hidden="true"><span>${icon(tapSeek.side > 0 ? 'cw' : 'ccw', 26)}</span><b>${tapSeek.side > 0 ? '+' : '−'}${tapSeek.total} с</b></div>` : '');
      fill('boost', boosted ? `<div class="mw__pill mw__pill--top mw-fade">2× ${icon('next', 16)}</div>` : '');
      fill('seekpill', gesture === 'seek' ? `<div class="mw__pill mw__pill--center" aria-live="polite"><b>${formatTime(scrubTime)}</b><span>${scrubTime - st.pos >= 0 ? '+' : '−'}${formatTime(Math.abs(scrubTime - st.pos))}</span></div>` : '');
      drawHud();
      fill('buffer', ready && st.buffering && !resumePrompt ? '<span class="mw__spinner mw__buffering" aria-hidden="true"></span>' : '');
      fill('error', error ? `<div class="mw__error" role="alert"><p><b>${esc(error.title)}</b><br>${esc(error.text)}</p><div class="mw__error-actions">${(error.actions || []).map((a) => `<button type="button" class="mw__btn${a.primary ? ' mw__btn--fill' : ''}" data-act="error" data-arg="${a.id}">${esc(a.label)}</button>`).join('')}<button type="button" class="mw__btn" data-act="back">Назад</button></div></div>` : '');
      fill('resume', resumePrompt && ready ? resumeHtml(resumePrompt) : '');
      if (renderNext(slot('next'), 'mw__btn mw__btn--fill', 'mw__btn') === 'opened') { const go = $('.seans-next-go', root); if (go) go.focus({ preventScroll: true }); }
      fill('unlock', locked && controlsVisible ? `<button type="button" class="mw__unlock mw-fade${chromeArmed ? '' : ' mw__unlock--inert'}" data-act="unlock">${icon('unlock', 20)} <span>Разблокировать</span></button>` : '');

      const key = sheet ? sheet + JSON.stringify(tracks) + st.rate : '';
      if (key !== sheetKey) {
        const scroll = $('.mw__sheet-body', root);
        const top = scroll ? scroll.scrollTop : 0;
        const wasOpen = !!sheetKey;
        sheetKey = key;
        slot('sheet').innerHTML = sheetHtml();
        const body = $('.mw__sheet-body', root);
        if (body && wasOpen) { body.scrollTop = top; $('.mw__sheet', root).style.animation = 'none'; }
      }
      tick();
    }

    function tick() {
      const shown = timelineDragging || gesture === 'seek' ? scrubTime : st.pos;
      const pct = st.dur > 0 ? Math.min(100, (shown / st.dur) * 100) : 0;
      el.time.textContent = formatTime(shown);
      el.duration.textContent = formatTime(st.dur);
      el.played.style.width = pct + '%';
      el.thumb.style.left = pct + '%';
      el.buffered.style.width = (st.dur > 0 ? Math.min(100, (st.buf / st.dur) * 100) : 0) + '%';
      el.track.classList.toggle('mw__track--active', timelineDragging);
      el.bubble.hidden = !timelineDragging;
      if (timelineDragging) el.bubble.textContent = formatTime(scrubTime);
      el.hit.setAttribute('aria-valuenow', String(Math.round(shown)));
      el.hit.setAttribute('aria-valuemax', String(Math.round(st.dur)));
    }

    let wasPlaying = false;
    return {
      sync: render,
      tick() {
        const playing = st.playing;
        if (playing !== wasPlaying) {
          wasPlaying = playing;
          // на паузе панели не прячутся; при старте воспроизведения — снова таймер
          if (playing && controlsVisible) scheduleHide();
          render();
          return;
        }
        if (st.buffering !== !!slot('buffer').firstChild && firstFrame) { render(); return; }
        if (controlsVisible || timelineDragging) tick();
      },
      firstFrame() { render(); showControls(); },
      switching(text) {
        sheet = null; locked = false;
        $('.mw__loading-sub', root).textContent = text;
        render();
      },
      ended() { showControls(); render(); },
      nextTick() { const b = root.querySelector('[data-next-left]'); if (b && next) b.textContent = String(next.left); },
      media(action) { if (action === 'toggle') togglePlay(); showControls(); },
      back() {
        if (next) { dismissNext(); showControls(); return true; }
        if (sheet) { closeSheet(); return true; }
        if (locked) { showControls(); return true; }
        return false;
      },
    };
  }

  function resumeHtml(p) {
    const pct = p.duration > 0 ? Math.min(100, (p.position / p.duration) * 100) : 0;
    return `<div class="resume-prompt" role="dialog" aria-label="Продолжить просмотр">
      <div class="resume-prompt__text"><strong class="resume-prompt__title">Продолжить с ${formatTime(p.position)}?</strong>
      <span class="resume-prompt__sub">Вы остановились на ${formatTime(p.position)}${p.duration > 0 ? ' из ' + formatTime(p.duration) : ''}</span></div>
      <div class="resume-prompt__bar" aria-hidden="true"><span class="resume-prompt__bar-fill" style="width:${pct}%"></span></div>
      <div class="resume-prompt__actions"><button type="button" class="mw__btn mw__btn--fill" data-act="resume">Продолжить</button><button type="button" class="mw__btn" data-act="restart">С начала</button></div>
    </div>`;
  }

  // ═══ ТВ: AnixApp Watch.tv ════════════════════════════════════════════════════════
  function tvShell() {
    const HIDE_PLAYING_MS = 4000;
    const HIDE_PAUSED_MS = 8000;
    const SEEK_FLASH_MS = 900;
    const TIMELINE_STEP_SEC = 5;

    let overlayVisible = false;
    let settingsOpen = false;
    let overlayTimer = 0;
    let timelineFocused = false;
    let scrubbing = false;
    let seekPreviewPct = 0;
    let seekFlash = null, seekFlashTimer = 0;

    document.documentElement.classList.add('tv-mode', 'tv-android');
    const root = h('<div class="tv-watch" role="application" aria-label="Плеер"></div>');
    const meta = cfg.subtitle;
    root.innerHTML = `
      <div class="tv-watch__stage">
        <div class="tv-watch__loading" role="status">
          ${cfg.poster ? `<div class="tv-watch__loading-art" aria-hidden="true"><img src="${esc(cfg.poster)}" alt="" decoding="async"><div class="tv-watch__loading-scrim"></div></div>` : ''}
          <div class="tv-watch__loading-main">
            <p class="tv-watch__loading-title">${esc(cfg.title)}</p>
            ${meta ? `<p class="tv-watch__loading-meta">${esc(meta)}</p>` : ''}
            <div class="tv-watch__loading-status"><span class="tv-watch__spinner" aria-hidden="true"></span><span>Загружаем видео…</span></div>
          </div>
        </div>
        <div data-slot="error"></div>
      </div>
      <div data-slot="paused"></div>
      <div data-slot="buffer"></div>
      <div data-slot="flash"></div>
      <div data-slot="next"></div>
      <div class="tv-watch__overlay tv-watch__overlay--hidden">
        <header class="tv-watch__top">
          <h1 class="tv-watch__top-title">${esc(cfg.title)}</h1>
          <div class="tv-watch__top-chips">
            ${cfg.subtitle ? `<span class="tv-watch__chip tv-watch__chip--accent">${esc(cfg.subtitle)}</span>` : ''}
          </div>
        </header>
        <div class="tv-watch__center">
          <button type="button" class="tv-watch__play" data-act="play" aria-label="Пауза"></button>
        </div>
        <footer class="tv-watch__dock">
          <div data-slot="prompt"></div>
          <div class="tv-watch__scrub">
            <button type="button" class="tv-watch__timeline" role="slider" aria-label="Позиция воспроизведения" aria-valuemin="0" aria-valuemax="100">
              <div class="tv-watch__track">
                <div class="tv-watch__track-buffered"></div>
                <div class="tv-watch__track-played"></div>
                <div class="tv-watch__track-scrub" hidden></div>
                <div class="tv-watch__timeline-thumb"><span class="tv-watch__thumb-bubble" hidden></span></div>
              </div>
            </button>
            <div class="tv-watch__scrub-times">
              <span class="tv-watch__time" data-slot="time">0:00</span>
              <span class="tv-watch__scrub-hint" data-slot="hint"></span>
              <span class="tv-watch__time tv-watch__time--muted" data-slot="duration">0:00</span>
            </div>
          </div>
          <div class="tv-watch__dock-bar">
            <div class="tv-watch__dock-group">
              ${cfg.sourceAction ? `<button type="button" class="tv-watch__dock-btn tv-watch__dock-btn--icon" data-act="source" aria-label="${esc(cfg.sourceAction)}"><span class="tv-watch__dock-icon" aria-hidden="true">${icon(cfg.sourceAction === 'Раздача' ? 'folder' : 'source', 22)}</span><span class="tv-watch__dock-text"><span class="tv-watch__dock-label">${esc(cfg.sourceAction)}</span><span class="tv-watch__dock-value">${esc(cfg.sourceLabel || 'Сменить')}</span></span></button>` : ''}
              <button type="button" class="tv-watch__dock-btn tv-watch__dock-btn--icon" data-act="audio" aria-label="Озвучка и субтитры"><span class="tv-watch__dock-icon" aria-hidden="true">${icon('voice', 22)}</span><span class="tv-watch__dock-text"><span class="tv-watch__dock-label">Озвучка</span></span></button>
              <button type="button" class="tv-watch__dock-btn" data-act="skip" aria-label="Вперёд на ${SKIP_STEP} с"><span class="tv-watch__dock-icon" aria-hidden="true">${icon('fwd', 22)}</span><span class="tv-watch__dock-text"><span class="tv-watch__dock-label">+${SKIP_STEP} с</span></span></button>
              ${cfg.hasPrev ? `<button type="button" class="tv-watch__dock-btn" data-act="prev" aria-label="Предыдущая серия"><span class="tv-watch__dock-icon" aria-hidden="true">${icon('prev', 22)}</span><span class="tv-watch__dock-text"><span class="tv-watch__dock-label">Предыдущая</span></span></button>` : ''}
              ${cfg.hasNext ? `<button type="button" class="tv-watch__dock-btn" data-act="next" aria-label="Следующая серия"><span class="tv-watch__dock-text"><span class="tv-watch__dock-label">Следующая</span></span><span class="tv-watch__dock-icon" aria-hidden="true">${icon('next', 22)}</span></button>` : ''}
            </div>
            <div class="tv-watch__dock-group tv-watch__dock-group--end">
              <button type="button" class="tv-watch__dock-btn tv-watch__dock-btn--icon" data-act="settings" aria-label="Настройки"><span class="tv-watch__dock-icon" aria-hidden="true">${icon('settings', 22)}</span><span class="tv-watch__dock-text"><span class="tv-watch__dock-label">Настройки</span><span class="tv-watch__dock-value" data-slot="rateq"></span></span></button>
            </div>
          </div>
        </footer>
      </div>
      <div data-slot="settings"></div>`;
    document.body.appendChild(root);

    const slot = (name) => $('[data-slot="' + name + '"]', root);
    function fill(name, html) { const s = slot(name); if (s.innerHTML !== html) { s.innerHTML = html; return true; } return false; }
    const el = {
      loading: $('.tv-watch__loading', root), overlay: $('.tv-watch__overlay', root), play: $('.tv-watch__play', root),
      scrub: $('.tv-watch__scrub', root), timeline: $('.tv-watch__timeline', root), buffered: $('.tv-watch__track-buffered', root),
      played: $('.tv-watch__track-played', root), scrubPart: $('.tv-watch__track-scrub', root), thumb: $('.tv-watch__timeline-thumb', root),
      bubble: $('.tv-watch__thumb-bubble', root), time: slot('time'), duration: slot('duration'), hint: slot('hint'),
      rateq: slot('rateq'), top: $('.tv-watch__top', root),
    };

    function progressPct() { return st.dur > 0 ? Math.min(100, (st.pos / st.dur) * 100) : 0; }
    function thumbPct() { return timelineFocused ? seekPreviewPct : progressPct(); }
    function scrubDeltaSec() { return timelineFocused ? ((seekPreviewPct - progressPct()) / 100) * st.dur : 0; }

    function canAutoHide() {
      if (!firstFrame || error) return false;
      if (settingsOpen || resumePrompt || next || scrubbing) return false;
      return true;
    }
    function scheduleHide() {
      if (overlayTimer) window.clearTimeout(overlayTimer);
      overlayTimer = 0;
      if (!overlayVisible) return;
      overlayTimer = window.setTimeout(() => {
        overlayTimer = 0;
        if (!canAutoHide()) { scheduleHide(); return; }
        hideOverlay();
      }, paused() ? HIDE_PAUSED_MS : HIDE_PLAYING_MS);
    }
    function showOverlay() { overlayVisible = true; render(); scheduleHide(); }
    function hideOverlay() {
      overlayVisible = false;
      if (overlayTimer) window.clearTimeout(overlayTimer);
      render();
      el.play.focus();
    }
    function flashSeek(seconds) {
      const dir = seconds < 0 ? -1 : 1;
      const step = Math.round(Math.abs(seconds));
      const total = seekFlash && seekFlash.dir === dir ? seekFlash.total + step : step;
      seekFlash = { dir, total, key: (seekFlash ? seekFlash.key : 0) + 1 };
      if (seekFlashTimer) window.clearTimeout(seekFlashTimer);
      seekFlashTimer = window.setTimeout(() => { seekFlash = null; seekFlashTimer = 0; render(); }, SEEK_FLASH_MS);
      render(true);
    }
    function tvSeekBy(seconds, showUi) {
      if (!(st.dur > 0)) return;
      const prev = st.pos;
      const target = Math.max(0, Math.min(st.dur, prev + seconds));
      seekTo(target);
      if (Math.abs(target - prev) >= 0.5) flashSeek(seconds);
      if (showUi) showOverlay();
    }
    function seekToPct(pct) {
      const clamped = Math.max(0, Math.min(100, pct));
      seekTo((clamped / 100) * st.dur);
      seekPreviewPct = clamped;
      scrubbing = false;
      showOverlay();
    }
    function nudgeTimeline(dir) {
      if (!(st.dur > 0)) return;
      scrubbing = true;
      const stepPct = Math.max(0.35, (TIMELINE_STEP_SEC / st.dur) * 100);
      seekPreviewPct = Math.max(0, Math.min(100, seekPreviewPct + dir * stepPct));
      showOverlay();
    }
    el.timeline.addEventListener('focus', () => { timelineFocused = true; scrubbing = false; seekPreviewPct = progressPct(); showOverlay(); });
    el.timeline.addEventListener('blur', () => { timelineFocused = false; scrubbing = false; render(); });
    el.timeline.addEventListener('pointerdown', (event) => {
      const rect = $('.tv-watch__track', root).getBoundingClientRect();
      if (rect.width > 0) seekToPct(((event.clientX - rect.left) / rect.width) * 100);
    });
    el.timeline.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault(); event.stopPropagation();
        nudgeTimeline(event.key === 'ArrowLeft' ? -1 : 1);
        return;
      }
      if (event.key === 'Enter' || event.key === 'NumpadEnter') {
        event.preventDefault(); event.stopPropagation();
        // Точка разошлась с видео — переходим в неё; совпадает — OK работает как пауза/плей.
        if (scrubbing || Math.abs(scrubDeltaSec()) >= 1) seekToPct(seekPreviewPct);
        else { togglePlay(); showOverlay(); }
      }
    });

    function openSettings(section) {
      refreshTracks();
      settingsOpen = true;
      overlayVisible = true;
      if (overlayTimer) window.clearTimeout(overlayTimer);
      render();
      const col = section && $('[data-col="' + section + '"]', root);
      const first = col ? $('.tv-watch__settings-item--active', col) || $('button', col) : $('.tv-watch__settings .tv-watch__settings-item--active', root) || $('.tv-watch__settings button', root);
      if (first) first.focus();
    }
    function closeSettings() { settingsOpen = false; render(); showOverlay(); el.play.focus(); }

    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      const act = b.getAttribute('data-act');
      const arg = b.getAttribute('data-arg');
      switch (act) {
        case 'play': togglePlay(); showOverlay(); break;
        case 'settings': openSettings(); break;
        case 'audio': openSettings(tracks.audio.length ? 'audio' : null); break;
        case 'skip': tvSeekBy(SKIP_STEP, true); break;
        case 'next': goNext(); break;
        case 'prev': goPrev(); break;
        case 'cancel-next': dismissNext(); showOverlay(); el.play.focus(); break;
        case 'source': call('source'); break;
        case 'back': call('back'); break;
        case 'rate': setRate(Number(arg)); render(); break;
        case 'quality': call('quality', arg); tracks.quality.current = Number(arg); render(); break;
        case 'track-audio': call('audio', arg); break;
        case 'track-text': call('text', arg); break;
        case 'resume': acceptResume(); showOverlay(); el.play.focus(); break;
        case 'restart': declineResume(); showOverlay(); el.play.focus(); break;
        case 'error': call(arg); break;
      }
    });

    // ── Пульт: свободная навигация крестовиной по видимым кнопкам ───────────────
    function focusables() {
      const scope = settingsOpen ? $('.tv-watch__settings', root) : error ? slot('error') : next ? slot('next') : el.overlay;
      return Array.from(scope.querySelectorAll('button')).filter((b) => !b.disabled && b.offsetParent !== null && !b.closest('[hidden]'));
    }
    function moveFocus(dir) {
      const list = focusables();
      const cur = document.activeElement;
      if (!list.length) return;
      if (!list.includes(cur)) { list[0].focus(); return; }
      const a = cur.getBoundingClientRect();
      const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      let best = null, bestScore = Infinity;
      for (const b of list) {
        if (b === cur) continue;
        const r = b.getBoundingClientRect();
        const bx = r.left + r.width / 2, by = r.top + r.height / 2;
        const dx = bx - ax, dy = by - ay;
        let main, cross;
        if (dir === 'left') { if (r.right > a.left + 1) continue; main = -dx; cross = Math.abs(dy); }
        else if (dir === 'right') { if (r.left < a.right - 1) continue; main = dx; cross = Math.abs(dy); }
        else if (dir === 'up') { if (r.bottom > a.top + 1) continue; main = -dy; cross = Math.abs(dx); }
        else { if (r.top < a.bottom - 1) continue; main = dy; cross = Math.abs(dx); }
        const score = main + cross * 2;
        if (score < bestScore) { bestScore = score; best = b; }
      }
      if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); }
    }
    root.addEventListener('focusin', (e) => { if (e.target.setAttribute) e.target.setAttribute('data-tv-focus', 'true'); });
    root.addEventListener('focusout', (e) => { if (e.target.removeAttribute) e.target.removeAttribute('data-tv-focus'); });

    const DIRS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    window.addEventListener('keydown', (event) => {
      const dir = DIRS[event.key];
      const enter = event.key === 'Enter' || event.key === 'NumpadEnter';
      if (!firstFrame && !error) return;
      if (error || settingsOpen || (next && slot('next').firstChild)) {
        if (dir) { event.preventDefault(); moveFocus(dir); }
        else if (enter && document.activeElement && document.activeElement.tagName === 'BUTTON') { event.preventDefault(); document.activeElement.click(); }
        return;
      }
      if (!overlayVisible) {
        // Панель скрыта: ◀ ▶ перематывают без интерфейса, остальное её показывает.
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); tvSeekBy(event.key === 'ArrowLeft' ? -SEEK_STEP : SEEK_STEP, false); return; }
        if (dir || enter) {
          event.preventDefault();
          if (enter) togglePlay();
          showOverlay();
          el.play.focus();
        }
        return;
      }
      scheduleHide();
      if (dir) { event.preventDefault(); moveFocus(dir); return; }
      if (enter && document.activeElement && document.activeElement.tagName === 'BUTTON' && document.activeElement !== el.timeline) {
        event.preventDefault();
        document.activeElement.click();
      }
    }, true);

    function settingsHtml() {
      if (!settingsOpen) return '';
      const item = (on, act, arg, label) => `<button type="button" class="tv-watch__settings-item${on ? ' tv-watch__settings-item--active' : ''}" data-act="${act}" data-arg="${arg}"><span>${esc(label)}</span></button>`;
      let cols = '';
      if (tracks.audio.length) cols += `<div class="tv-watch__settings-col" data-col="audio"><h3 class="tv-watch__settings-title">Озвучка</h3><div class="tv-watch__settings-list">${tracks.audio.map((t, i) => item(t.on, 'track-audio', i, t.name)).join('')}</div></div>`;
      if (tracks.text.length) cols += `<div class="tv-watch__settings-col" data-col="text"><h3 class="tv-watch__settings-title">Субтитры</h3><div class="tv-watch__settings-list">${item(!tracks.text.some((t) => t.on), 'track-text', -1, 'Выключены')}${tracks.text.map((t, i) => item(t.on, 'track-text', i, t.name)).join('')}</div></div>`;
      if (tracks.quality.options.length) cols += `<div class="tv-watch__settings-col" data-col="quality"><h3 class="tv-watch__settings-title">Качество</h3><div class="tv-watch__settings-list">${tracks.quality.options.map((q) => item(tracks.quality.current === q.id, 'quality', q.id, q.label)).join('')}</div></div>`;
      cols += `<div class="tv-watch__settings-col" data-col="rate"><h3 class="tv-watch__settings-title">Скорость</h3><div class="tv-watch__settings-list">${RATE_OPTIONS.map((r) => item(st.rate === r, 'rate', r, r === 1 ? 'Обычная' : String(r).replace('.', ','))).join('')}</div></div>`;
      return `<div class="tv-watch__settings" role="dialog" aria-modal="true" aria-label="Настройки воспроизведения"><div class="tv-watch__settings-card"><h2 class="tv-watch__panel-title">Настройки</h2>${cols}</div></div>`;
    }

    let settingsKey = '';
    function render(force) {
      const ready = firstFrame && !error;
      root.classList.toggle('tv-watch--chrome-hidden', ready && !overlayVisible && !settingsOpen);
      root.classList.toggle('tv-watch--error', !!error);
      el.loading.hidden = firstFrame || !!error;
      el.overlay.hidden = !ready;
      el.overlay.classList.toggle('tv-watch__overlay--hidden', !overlayVisible && !settingsOpen);
      el.top.hidden = !overlayVisible;
      el.play.classList.toggle('tv-watch__play--hidden', !overlayVisible && !settingsOpen);
      el.play.innerHTML = icon(paused() ? 'play' : 'pause', 34);
      el.play.setAttribute('aria-label', paused() ? 'Воспроизвести' : 'Пауза');
      el.rateq.textContent = qualityShort() + ' · ' + rateLabel();

      fill('paused', ready && paused() && !overlayVisible && !settingsOpen ? `<div class="tv-watch__paused-badge" aria-hidden="true">${icon('pause', 22)} Пауза</div>` : '');
      fill('buffer', ready && st.buffering && !resumePrompt ? '<span class="mw__spinner mw__buffering" aria-hidden="true"></span>' : '');
      if (force || !seekFlash) {
        fill('flash', seekFlash && ready ? `<div class="tv-watch__seek-flash${seekFlash.dir < 0 ? ' tv-watch__seek-flash--back' : ''}" aria-hidden="true" data-k="${seekFlash.key}">
          <span class="tv-watch__seek-flash-arrows"><svg viewBox="0 0 24 24"><path d="M4 6l7 6-7 6z"/></svg><svg viewBox="0 0 24 24"><path d="M4 6l7 6-7 6z"/></svg><svg viewBox="0 0 24 24"><path d="M4 6l7 6-7 6z"/></svg></span>
          <span class="tv-watch__seek-flash-label">${seekFlash.dir < 0 ? '−' : '+'}${seekFlash.total} с</span>
          <span class="tv-watch__seek-flash-time">${formatTime(st.pos)}</span></div>` : '');
      }
      const errorChanged = fill('error', error ? `<div class="tv-watch__error" role="alert"><p class="tv-watch__error-title">${esc(error.title)}</p><p class="tv-watch__loading-meta">${esc(error.text)}</p>${(error.actions || []).map((a) => `<button type="button" class="tv-watch__btn${a.primary ? ' tv-watch__btn--primary' : ''}" data-act="error" data-arg="${a.id}">${esc(a.label)}</button>`).join('')}<button type="button" class="tv-watch__btn" data-act="back">Назад</button></div>` : '');
      if (errorChanged && error) { const b = $('.tv-watch__error .tv-watch__btn--primary', root) || $('.tv-watch__error button', root); if (b) b.focus(); }
      let prompt = '';
      if (resumePrompt) {
        prompt = `<div class="tv-watch__skip-row tv-watch__resume" role="group" aria-label="Продолжить просмотр"><span class="tv-watch__resume-text"><b>Продолжить с ${formatTime(resumePrompt.position)}?</b><span>Вы остановились на ${formatTime(resumePrompt.position)}${resumePrompt.duration > 0 ? ' из ' + formatTime(resumePrompt.duration) : ''}</span></span><button type="button" class="tv-watch__skip-btn tv-watch__skip-btn--accent tv-watch__resume-go" data-act="resume">Продолжить</button><button type="button" class="tv-watch__skip-btn tv-watch__skip-btn--ghost" data-act="restart">С начала</button></div>`;
      }
      const nextState = renderNext(slot('next'), 'tv-watch__btn tv-watch__btn--primary', 'tv-watch__btn');
      if (nextState === 'opened') { const go = $('.seans-next-go', root); if (go) go.focus(); }
      else if (nextState === 'closed' && (!document.activeElement || document.activeElement === document.body)) { if (overlayVisible) el.play.focus(); }
      const hadFocus = slot('prompt').contains(document.activeElement);
      const promptChanged = fill('prompt', prompt);
      if (promptChanged && prompt && (!hadFocus || !slot('prompt').contains(document.activeElement))) {
        const go = $('.tv-watch__skip-btn--accent', slot('prompt'));
        if (go && (!hadFocus || document.activeElement === document.body)) go.focus();
      } else if (promptChanged && !prompt && hadFocus) el.play.focus();

      const key = settingsOpen ? JSON.stringify(tracks) + st.rate : '';
      if (key !== settingsKey) {
        const focusedAct = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-act');
        const focusedArg = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-arg');
        const wasOpen = !!settingsKey;
        settingsKey = key;
        slot('settings').innerHTML = settingsHtml();
        if (wasOpen && settingsOpen) {
          $('.tv-watch__settings', root).style.animation = 'none';
          const again = $('[data-act="' + focusedAct + '"][data-arg="' + focusedArg + '"]', slot('settings'));
          if (again) again.focus();
        }
      }
      tick();
    }

    function hintHtml() {
      if (scrubbing || Math.abs(scrubDeltaSec()) >= 1) return '<span class="tv-watch__hint"><kbd>OK</kbd>Перейти</span><span class="tv-watch__hint"><kbd>↩</kbd>Отмена</span>';
      if (timelineFocused) return `<span class="tv-watch__hint"><kbd>◀ ▶</kbd>Перемотка</span><span class="tv-watch__hint"><kbd>OK</kbd>${paused() ? 'Играть' : 'Пауза'}</span>`;
      return '';
    }
    function tick() {
      const pct = progressPct(), thumb = thumbPct(), delta = scrubDeltaSec();
      el.played.style.width = pct + '%';
      el.buffered.style.width = (st.dur > 0 ? Math.min(100, (st.buf / st.dur) * 100) : 0) + '%';
      el.thumb.style.left = thumb + '%';
      el.scrub.classList.toggle('tv-watch__scrub--active', timelineFocused);
      el.timeline.classList.toggle('tv-watch__timeline--focused', timelineFocused);
      el.timeline.disabled = !(st.dur > 0);
      el.timeline.setAttribute('aria-valuenow', String(Math.round(thumb)));
      const showScrub = timelineFocused && Math.abs(delta) >= 1;
      el.scrubPart.hidden = !showScrub;
      if (showScrub) { el.scrubPart.style.left = Math.min(pct, thumb) + '%'; el.scrubPart.style.width = Math.abs(thumb - pct) + '%'; }
      el.bubble.hidden = !timelineFocused;
      if (timelineFocused) {
        const html = `<b>${formatTime((thumb / 100) * st.dur)}</b>${Math.abs(delta) >= 1 ? `<span>${delta > 0 ? '+' : '−'}${formatTime(Math.abs(delta))}</span>` : ''}`;
        if (el.bubble.innerHTML !== html) el.bubble.innerHTML = html;
      }
      el.time.textContent = formatTime(st.pos);
      el.duration.textContent = formatTime(st.dur);
      const hint = hintHtml();
      if (el.hint.innerHTML !== hint) el.hint.innerHTML = hint;
    }

    let wasPlaying = false;
    return {
      sync: () => render(),
      tick() {
        if (st.playing !== wasPlaying) { wasPlaying = st.playing; render(); if (overlayVisible) scheduleHide(); return; }
        if (st.buffering !== !!slot('buffer').firstChild && firstFrame) { render(); return; }
        if (overlayVisible) tick();
      },
      firstFrame() { showOverlay(); el.play.focus(); },
      switching(text) {
        settingsOpen = false; overlayVisible = false;
        const status = $('.tv-watch__loading-status span:last-child', root);
        if (status) status.textContent = text;
        render();
      },
      ended() { showOverlay(); el.play.focus(); },
      nextTick() { const b = root.querySelector('[data-next-left]'); if (b && next) b.textContent = String(next.left); },
      media(action) {
        if (action === 'toggle') { togglePlay(); showOverlay(); }
        else if (action === 'ff') tvSeekBy(SEEK_STEP, false);
        else if (action === 'rew') tvSeekBy(-SEEK_STEP, false);
      },
      back() {
        if (settingsOpen) { closeSettings(); return true; }
        if (scrubbing || (timelineFocused && Math.abs(scrubDeltaSec()) >= 1)) { scrubbing = false; seekPreviewPct = progressPct(); showOverlay(); return true; }
        if (!firstFrame || error || resumePrompt) return false;
        if (next) { dismissNext(); return true; }
        if (overlayVisible) { hideOverlay(); return true; }
        return false;
      },
    };
  }

  const ui = TV ? tvShell() : phoneShell();
  refreshTracks();
  ui.sync();
  // Нет первого кадра за 3,5 с (например, звук без картинки) — не держим экран загрузки вечно.
  window.setTimeout(() => { if (!firstFrame && st.ready) window.SeansPlayer.event('firstFrame'); }, 3500);
  window.setInterval(() => { if (!firstFrame && st.ready && st.pos > 0.3) window.SeansPlayer.event('firstFrame'); }, 1000);
  call('ready');
})();
