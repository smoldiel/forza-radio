'use strict';

const $ = (id) => document.getElementById(id);
const audio = $('audio');
const emblem = $('emblem');
const emblemGlyph = $('emblemGlyph');
const emblemLogo = $('emblemLogo');
const np = $('np');
const stationName = $('stationName');
const stationTagline = $('stationTagline');
const freqEl = $('freq');
const track = $('track');
const trackTitle = $('trackTitle');
const trackArtist = $('trackArtist');
const progressFill = $('progressFill');
const timeNow = $('timeNow');
const timeDur = $('timeDur');
const prevBtn = $('prevBtn');
const nextBtn = $('nextBtn');
const dots = $('dots');
const volSlider = $('volSlider');
const volBtn = $('volBtn');
const reactBtn = $('reactBtn');
const viz = $('viz');
const vctx = viz.getContext('2d');
const vuBars = [...$('vu').querySelectorAll('i')];
const qNext = $('qNext');
const qRecent = $('qRecent');

const AUDIO_BASE = ((window.RADIO_CONFIG && window.RADIO_CONFIG.audioBase) || '/audio').replace(/\/$/, '');
const SAME_ORIGIN = AUDIO_BASE === '/audio' || AUDIO_BASE.startsWith(location.origin);
const VIZ_REAL = SAME_ORIGIN || !!(window.RADIO_CONFIG && window.RADIO_CONFIG.audioCors);
const LEVEL_AUDIO = !(window.RADIO_CONFIG && window.RADIO_CONFIG.levelAudio === false);
const MANIFEST_URL = '/manifest.json';
// Mobile browsers suspend the AudioContext when the tab is backgrounded / the
// screen locks, which stops playback. So on mobile we skip Web Audio entirely
// to keep music playing in the background (visualizer falls back to synthetic).
const IS_MOBILE = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
const USE_WEBAUDIO = VIZ_REAL && !IS_MOBILE;
if (USE_WEBAUDIO && !SAME_ORIGIN) audio.crossOrigin = 'anonymous';

// Short "radio tuning" blip played when switching stations (a site asset, same
// origin — so it works regardless of where the music is hosted).
const tuneSfx = new Audio('/sfx/tune.mp3');
tuneSfx.preload = 'auto';

const state = {
  epoch: 0,
  clockOffset: 0,
  stations: [],
  current: null,
  stationIndex: 0,
  index: -1,
  switching: false,
  lastVol: 0.8,
  userVol: 0.8,
  reactOff: false,
  errAt: 0,
  errCount: 0,
};

const estServerNow = () => Date.now() + state.clockOffset;
const mod = (n, m) => ((n % m) + m) % m;
const srcFor = (t) => AUDIO_BASE + '/' + t.path;
const label = (t) => (t && t.artist ? t.artist + ' — ' : '') + (t ? t.title : '');

function fmt(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
function hexToRgb(h) {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function lerpColor(a, b, t) {
  if (a[0] !== '#' || b[0] !== '#') return a;
  const A = hexToRgb(a), B = hexToRgb(b);
  return `rgb(${Math.round(A[0] + (B[0] - A[0]) * t)},${Math.round(A[1] + (B[1] - A[1]) * t)},${Math.round(A[2] + (B[2] - A[2]) * t)})`;
}

// ----- clock from the CDN `Date` header (no backend needed) -----
function applyServerDate(headerDate, rttMid) {
  if (!headerDate) return;
  const serverMs = Date.parse(headerDate);
  if (!isNaN(serverMs)) state.clockOffset = serverMs + rttMid - Date.now();
}
async function syncClock() {
  try {
    const t0 = Date.now();
    const r = await fetch(MANIFEST_URL, { method: 'HEAD', cache: 'no-store' });
    applyServerDate(r.headers.get('date'), (Date.now() - t0) / 2);
  } catch { /* keep previous offset */ }
}

function locate(station, atMs) {
  const pos = mod(atMs / 1000 - state.epoch / 1000, station.total);
  const items = station.tracks;
  let i = items.length - 1;
  for (let k = 0; k < items.length; k++) {
    if (pos < items[k].start) { i = k - 1; break; }
  }
  if (i < 0) i = 0;
  return { index: i, offset: pos - items[i].start };
}

// ----- render -----
function applyTheme(s) {
  document.documentElement.style.setProperty('--accent', s.color);
  document.documentElement.style.setProperty('--accent2', s.color2);
}
function renderStationHeader(s) {
  emblemGlyph.textContent = s.glyph;
  if (s.logo) {
    emblemLogo.src = s.logo;
    emblem.classList.add('has-logo');
    emblem.classList.toggle('logo-light', !!s.logoLight);
  } else {
    emblemLogo.removeAttribute('src');
    emblem.classList.remove('has-logo', 'logo-light');
  }
  stationName.textContent = s.name;
  stationTagline.textContent = s.tagline || 'SYNCED BROADCAST';
  freqEl.textContent = s.freq ? s.freq.toFixed(1) + ' FM' : '';
}
function renderItem(item, skipBump) {
  trackTitle.textContent = item.title || '—';
  trackArtist.textContent = item.artist || '';
  updateMediaSession(item);
  updateQueue();
  if (!skipBump) { track.classList.remove('bump'); void track.offsetWidth; track.classList.add('bump'); }
}
// Upcoming track + the couple that just played (the schedule is a fixed loop).
function updateQueue() {
  const s = state.current;
  if (!s || !s.tracks.length) return;
  const n = s.tracks.length, i = state.index;
  qNext.textContent = label(s.tracks[(i + 1) % n]);
  qRecent.replaceChildren();
  for (let k = 1; k <= 2; k++) {
    const row = document.createElement('div');
    row.className = 'q-row';
    row.textContent = label(s.tracks[mod(i - k, n)]);
    qRecent.appendChild(row);
  }
}
function swapEmblem() {
  emblem.classList.remove('swap'); void emblem.offsetWidth; emblem.classList.add('swap');
}
emblem.addEventListener('animationend', (e) => {
  if (e.animationName === 'spin-emblem') emblem.classList.remove('swap');
});

function buildDots() {
  dots.innerHTML = '';
  state.stations.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', s.name);
    b.addEventListener('click', () => {
      if (i !== state.stationIndex) goToStation(i, i > state.stationIndex ? 1 : -1);
    });
    dots.appendChild(b);
  });
  updateDots();
}
function updateDots() {
  const ch = dots.children;
  for (let i = 0; i < ch.length; i++) ch[i].classList.toggle('active', i === state.stationIndex);
}

// Reflect the current station in the URL so it can be shared/bookmarked.
function syncStationUrl(id) {
  try {
    const u = new URL(location.href);
    u.searchParams.set('station', id);
    history.replaceState(null, '', u);
  } catch { /* ignore */ }
}

// Lock-screen / notification metadata + controls.
function updateMediaSession(item) {
  if (!('mediaSession' in navigator)) return;
  const s = state.current;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: (item && item.title) || (s ? s.name : 'Forza Radio'),
      artist: (item && item.artist) || (s ? s.name : ''),
      album: s ? s.name : 'Forza Radio',
      artwork: s && s.logo ? [{ src: new URL(s.logo, location.href).href, sizes: '512x512', type: 'image/webp' }] : [],
    });
  } catch { /* MediaMetadata unsupported */ }
}
function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const set = (a, fn) => { try { ms.setActionHandler(a, fn); } catch {} };
  set('play', () => { if (state.current) tuneIn(); });
  set('pause', () => audio.pause());
  set('nexttrack', () => goToStation(state.stationIndex + 1, 1));
  set('previoustrack', () => goToStation(state.stationIndex - 1, -1));
}

function playTuneSfx() {
  try {
    tuneSfx.currentTime = 0;
    tuneSfx.volume = Math.min(0.6, state.userVol || 0.6);
    const p = tuneSfx.play();
    if (p && p.catch) p.catch(() => {});
  } catch { /* ignore */ }
}

function prepStation(s) {
  state.current = s;
  state.stationIndex = state.stations.indexOf(s);
  updateDots();
  syncStationUrl(s.id);
  applyTheme(s);
  renderStationHeader(s);
  swapEmblem();
  const { index } = locate(s, estServerNow());
  state.index = index;
  renderItem(s.tracks[index], true);
}

// Switch station with a coordinated transition: colours morph, emblem spins,
// the now-playing block slides out then in from the chosen direction.
function goToStation(targetIdx, dir) {
  const n = state.stations.length;
  if (!n || state.switching) return;
  const idx = mod(targetIdx, n);
  const target = state.stations[idx];
  if (!target || (state.current && target.id === state.current.id)) return;
  state.switching = true;
  playTuneSfx();
  const wasPlaying = document.body.classList.contains('playing');

  applyTheme(target);
  swapEmblem();
  np.classList.remove('enter-left', 'enter-right');
  np.classList.add(dir > 0 ? 'leave-left' : 'leave-right');

  setTimeout(() => {
    state.current = target;
    state.stationIndex = idx;
    updateDots();
    syncStationUrl(target.id);
    localStorage.setItem('forza:station', target.id);
    renderStationHeader(target);
    const loc = locate(target, estServerNow());
    state.index = loc.index;
    renderItem(target.tracks[loc.index], true);

    np.classList.remove('leave-left', 'leave-right');
    np.classList.add(dir > 0 ? 'enter-right' : 'enter-left');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      np.classList.remove('enter-left', 'enter-right');
      state.switching = false;
    }));

    if (wasPlaying) tuneIn();
  }, 200);
}

// ----- Web Audio graph (visualizer + optional loudness leveling, desktop only) -----
let audioCtx = null, analyser = null, freqData = null, synthArr = null, beatAnalyser = null, beatData = null;
function ensureGraph() {
  if (!USE_WEBAUDIO || audioCtx) {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    return;
  }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const src = audioCtx.createMediaElementSource(audio);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    freqData = new Uint8Array(analyser.frequencyBinCount);
    src.connect(analyser); // tap for the visualizer (pre-leveling = livelier)

    // Separate snappy tap for beat detection: low smoothing + wide dB range so
    // transients (kick/drums) stay visible instead of saturating.
    beatAnalyser = audioCtx.createAnalyser();
    beatAnalyser.fftSize = 256;
    beatAnalyser.smoothingTimeConstant = 0.5;
    beatAnalyser.minDecibels = -90;
    beatAnalyser.maxDecibels = -10;
    beatData = new Uint8Array(beatAnalyser.frequencyBinCount);
    src.connect(beatAnalyser);

    let tail = src;
    if (LEVEL_AUDIO) {
      // Even out track-to-track loudness on the fly: compressor -> makeup gain -> limiter.
      const lev = audioCtx.createDynamicsCompressor();
      lev.threshold.value = -26; lev.knee.value = 26; lev.ratio.value = 6;
      lev.attack.value = 0.004; lev.release.value = 0.3;
      const makeup = audioCtx.createGain();
      makeup.gain.value = 1.7;
      const lim = audioCtx.createDynamicsCompressor();
      lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20;
      lim.attack.value = 0.001; lim.release.value = 0.06;
      src.connect(lev); lev.connect(makeup); makeup.connect(lim);
      tail = lim;
    }
    tail.connect(audioCtx.destination);
  } catch { audioCtx = null; analyser = null; }
}

// ----- playback -----
function tuneIn() {
  const s = state.current;
  if (!s) return;
  const { index, offset } = locate(s, estServerNow());
  playTrack(index, offset);
}
function playTrack(index, offset) {
  const s = state.current;
  const t = s && s.tracks[index];
  if (!t) return;
  state.index = index;
  renderItem(t);
  audio.src = srcFor(t);
  const onMeta = () => {
    audio.removeEventListener('loadedmetadata', onMeta);
    if (offset > 0.2 && offset < t.dur - 0.2) {
      try { audio.currentTime = offset; } catch { /* start at 0 */ }
    }
    ensureGraph();
    const p = audio.play();
    if (p && p.catch) p.catch(() => { /* blocked until a user gesture */ });
  };
  audio.addEventListener('loadedmetadata', onMeta);
  audio.load();
}
function onEnded() {
  const s = state.current;
  if (!s) return;
  let { index, offset } = locate(s, estServerNow());
  if (index === state.index) { index = (state.index + 1) % s.tracks.length; offset = 0; }
  playTrack(index, offset);
}
function onError() {
  const s = state.current;
  if (!s || !audio.src) return;
  const now = Date.now();
  state.errCount = now - state.errAt < 2500 ? state.errCount + 1 : 0;
  state.errAt = now;
  if (state.errCount > s.tracks.length) return;
  playTrack((state.index + 1) % s.tracks.length, 0);
}

// ----- visualizer -----
let vizW = 0, vizH = 0, dpr = 1;
let bgPulse = 0, bassAvg = 0;
function sizeViz() {
  const r = viz.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  vizW = r.width; vizH = r.height;
  viz.width = Math.round(vizW * dpr);
  viz.height = Math.round(vizH * dpr);
}
function getSpectrum() {
  const playing = document.body.classList.contains('playing');
  if (analyser && playing) { analyser.getByteFrequencyData(freqData); return freqData; }
  if (!synthArr) synthArr = new Uint8Array(64);
  const t = performance.now() / 1000;
  const amp = playing ? 150 : 34;
  const floor = playing ? 38 : 8;
  for (let i = 0; i < synthArr.length; i++) {
    const v = (Math.sin(t * 2 + i * 0.5) * 0.5 + 0.5) * (Math.sin(t * 0.7 + i * 0.9) * 0.5 + 0.5);
    synthArr[i] = Math.max(0, Math.min(255, v * amp + floor));
  }
  return synthArr;
}
function levelOf(data) {
  const n = Math.min(20, data.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += data[i];
  return s / n / 255;
}
const BARS = 72;
function drawViz(data) {
  if (!vizW) return;
  vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  vctx.clearRect(0, 0, vizW, vizH);
  const cx = vizW / 2, cy = vizH / 2;
  const inner = vizW * 0.36;
  const maxLen = vizW / 2 - inner - 3;
  const c1 = (state.current && state.current.color) || '#2ff3c4';
  const c2 = (state.current && state.current.color2) || '#2bb6ff';
  vctx.lineWidth = 3;
  vctx.lineCap = 'round';
  for (let i = 0; i < BARS; i++) {
    const m = Math.min(i, BARS - i); // mirror across the vertical axis -> symmetric ring
    const idx = Math.floor((m / (BARS / 2)) * data.length * 0.8);
    const v = (data[idx] || 0) / 255;
    const len = 3 + v * maxLen;
    const ang = (i / BARS) * Math.PI * 2 - Math.PI / 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    vctx.strokeStyle = lerpColor(c1, c2, i / BARS);
    vctx.globalAlpha = 0.32 + v * 0.68;
    vctx.beginPath();
    vctx.moveTo(cx + ca * inner, cy + sa * inner);
    vctx.lineTo(cx + ca * (inner + len), cy + sa * (inner + len));
    vctx.stroke();
  }
  vctx.globalAlpha = 1;
}
function drawVU(level) {
  const mult = [1.0, 1.45, 0.8];
  for (let i = 0; i < vuBars.length; i++) {
    vuBars[i].style.height = Math.max(18, Math.min(100, level * 120 * mult[i])) + '%';
  }
}

// ----- main loop -----
function loop() {
  requestAnimationFrame(loop);
  const s = state.current;
  if (!s) return;
  let cur, dur;
  if (document.body.classList.contains('playing')) {
    const t = s.tracks[state.index];
    if (!t) return;
    cur = audio.currentTime || 0;
    dur = t.dur;
  } else {
    const loc = locate(s, estServerNow());
    if (loc.index !== state.index && !state.switching) {
      state.index = loc.index;
      renderItem(s.tracks[loc.index]);
    }
    cur = loc.offset;
    dur = s.tracks[loc.index].dur;
  }
  progressFill.style.width = Math.max(0, Math.min(100, (cur / dur) * 100)).toFixed(3) + '%';
  timeNow.textContent = fmt(cur);
  timeDur.textContent = fmt(dur);

  const data = getSpectrum();
  drawViz(data);
  drawVU(levelOf(data));
  // Beat-reactive background: punch on bass transients (kick/drums), then decay.
  const reactive = beatAnalyser && document.body.classList.contains('playing') && !state.reactOff;
  let target = 0;
  if (reactive) {
    beatAnalyser.getByteFrequencyData(beatData);
    let bass = 0;
    for (let k = 1; k <= 4; k++) bass += beatData[k];
    bass = bass / 4 / 255;
    bassAvg += (bass - bassAvg) * 0.05;
    target = Math.min(1, Math.max(0, (bass - bassAvg) * 4.5));
  } else {
    bassAvg = 0;
  }
  // Gentle attack + slow release so it swells with the beat instead of strobing.
  bgPulse += (target > bgPulse ? 0.14 : 0.05) * (target - bgPulse);
  document.documentElement.style.setProperty('--pulse', bgPulse.toFixed(3));
}

// ----- volume -----
function paintVol(x) { volSlider.style.setProperty('--fill', x * 100 + '%'); }
function updateVolIcon(x) { volBtn.dataset.level = x === 0 ? 'mute' : x < 0.5 ? 'low' : 'high'; }
function setVol(x) {
  x = Math.max(0, Math.min(1, x));
  state.userVol = x;
  audio.volume = x;
  volSlider.value = x;
  localStorage.setItem('forza:vol', String(x));
  paintVol(x);
  updateVolIcon(x);
}
function setupVolume() {
  let v = parseFloat(localStorage.getItem('forza:vol'));
  if (isNaN(v)) v = 0.8;
  state.lastVol = v > 0 ? v : 0.8;
  setVol(v);
  volSlider.addEventListener('input', () => {
    const x = parseFloat(volSlider.value);
    if (x > 0) state.lastVol = x;
    setVol(x);
  });
  volBtn.addEventListener('click', () => {
    if (state.userVol > 0) { state.lastVol = state.userVol; setVol(0); }
    else setVol(state.lastVol || 0.8);
  });
}
function setupReact() {
  state.reactOff = localStorage.getItem('forza:react') === 'off';
  reactBtn.classList.toggle('off', state.reactOff);
  reactBtn.addEventListener('click', () => {
    state.reactOff = !state.reactOff;
    localStorage.setItem('forza:react', state.reactOff ? 'off' : 'on');
    reactBtn.classList.toggle('off', state.reactOff);
  });
}

// ----- events -----
audio.addEventListener('playing', () => {
  document.body.classList.add('playing');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
});
audio.addEventListener('pause', () => {
  document.body.classList.remove('playing');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
});
audio.addEventListener('ended', onEnded);
audio.addEventListener('error', onError);

emblem.addEventListener('click', () => {
  if (document.body.classList.contains('playing')) audio.pause();
  else if (state.current) tuneIn();
});
prevBtn.addEventListener('click', () => goToStation(state.stationIndex - 1, -1));
nextBtn.addEventListener('click', () => goToStation(state.stationIndex + 1, 1));

document.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowLeft') goToStation(state.stationIndex - 1, -1);
  else if (e.key === 'ArrowRight') goToStation(state.stationIndex + 1, 1);
  else if (e.key === ' ') {
    e.preventDefault();
    if (document.body.classList.contains('playing')) audio.pause();
    else if (state.current) tuneIn();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !document.body.classList.contains('playing')) return;
  const s = state.current;
  if (!s) return;
  // Audio keeps playing in a background tab, so it usually stays in sync on its
  // own. Only re-tune if it actually drifted (e.g. the browser suspended it) —
  // otherwise re-seeking causes an audible jump on every tab switch.
  const { index, offset } = locate(s, estServerNow());
  if (index !== state.index || Math.abs((audio.currentTime || 0) - offset) > 3) tuneIn();
});
window.addEventListener('resize', sizeViz);

async function init() {
  if (IS_MOBILE) document.body.classList.add('is-mobile');
  sizeViz();
  requestAnimationFrame(loop);
  setupVolume();
  setupMediaSession();
  setupReact();
  let data;
  try {
    const t0 = Date.now();
    const r = await fetch(MANIFEST_URL, { cache: 'no-store' });
    applyServerDate(r.headers.get('date'), (Date.now() - t0) / 2);
    data = await r.json();
  } catch {
    stationName.textContent = 'Radio unavailable';
    stationTagline.textContent = '';
    return;
  }
  state.epoch = data.epoch;
  state.stations = data.stations || [];
  if (!state.stations.length) {
    stationName.textContent = 'No stations found';
    stationTagline.textContent = '';
    return;
  }
  sizeViz();
  state.stations.forEach((s) => { if (s.logo) { const img = new Image(); img.src = s.logo; } });
  buildDots();
  const urlId = new URLSearchParams(location.search).get('station');
  const savedId = localStorage.getItem('forza:station');
  const initial = state.stations.find((s) => s.id === urlId)
    || state.stations.find((s) => s.id === savedId)
    || state.stations[0];
  prepStation(initial);
  setInterval(syncClock, 30000);
}

// PWA: register on deployed sites only (skip localhost so dev edits aren't cached).
if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

init();
