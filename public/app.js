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
const themeBtn = $('themeBtn');
const glCanvas = $('gl');
const viz = $('viz');
const vctx = viz.getContext('2d');
const vuBars = [...$('vu').querySelectorAll('i')];
const qNext = $('qNext');
const qRecent = $('qRecent');
const liveBtn = $('liveBtn');
const liveLabel = $('liveLabel');
const progressEl = $('progress');
const shufBtn = $('shufBtn');
const playBtn = $('playBtn');
const prevTrackBtn = $('prevTrackBtn');
const nextTrackBtn = $('nextTrackBtn');
const listBtn = $('listBtn');
const plPanel = $('plPanel');
const plStationEl = $('plStation');
const plCount = $('plCount');
const plShare = $('plShare');
const plEditBtn = $('plEdit');
const plClose = $('plClose');
const plSubText = $('plSubText');
const plReset = $('plReset');
const plList = $('plList');
const plColorsEl = $('plColors');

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
  live: true,        // true = synced broadcast; false = personal player mode
  loadedIndex: -1,   // which s.tracks index the <audio> element actually has loaded
  pendingOffset: 0,  // where to start when personal playback resumes (not loaded yet)
  editMode: false,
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

// ----- player mode + per-station config (order / hidden / shuffle) -----
// No accounts: localStorage is the working store, and any station setup can be
// exported as a share-URL (#m=...) that restores it on any device. A track is
// addressed by a stable short id (hash of its file path), so configs survive
// manifest rebuilds — new tracks simply append after the custom order.
const CFG_KEY = 'forza:cfg', POS_KEY = 'forza:pos', MODE_KEY = 'forza:mode';
function loadStore(key) {
  try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
}
const cfgAll = loadStore(CFG_KEY);
const posAll = loadStore(POS_KEY);
const cfgFor = (id) => cfgAll[id] || {};
function saveCfg(id, c) {
  const empty = (!c.o || !c.o.length) && (!c.h || !c.h.length) && !c.sh;
  if (empty) delete cfgAll[id]; else cfgAll[id] = c;
  try { localStorage.setItem(CFG_KEY, JSON.stringify(cfgAll)); } catch { /* quota / private mode */ }
  const s = state.stations.find((x) => x.id === id);
  if (s) s._pl = null; // invalidate the derived playlist
}
function tidOf(path) {
  let h = 0x811c9dc5; // FNV-1a
  for (let i = 0; i < path.length; i++) { h ^= path.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
// Full tracklist in the user's order (hidden tracks still present, for the editor).
function orderedTracks(s) {
  const c = cfgFor(s.id);
  if (!c.o || !c.o.length) return s.tracks;
  const inOrder = new Set(c.o);
  return c.o.map((tid) => s.byTid.get(tid)).filter(Boolean)
    .concat(s.tracks.filter((t) => !inOrder.has(t.tid)));
}
// What personal playback actually cycles through: ordered minus hidden.
function playlistFor(s) {
  if (s._pl) return s._pl;
  const hid = new Set(cfgFor(s.id).h || []);
  let pl = orderedTracks(s).filter((t) => !hid.has(t.tid));
  if (!pl.length) pl = orderedTracks(s); // everything hidden — ignore the filter
  return (s._pl = pl);
}
function savePos() {
  if (liveActive()) return;
  const s = state.current;
  const t = s && s.tracks[state.index];
  if (!t) return;
  const at = state.loadedIndex === state.index ? (audio.currentTime || 0) : (state.pendingOffset || 0);
  posAll[s.id] = { tid: t.tid, t: Math.floor(at) };
  try { localStorage.setItem(POS_KEY, JSON.stringify(posAll)); } catch { /* ignore */ }
}
// Where to drop into a station: live — the broadcast position; personal — where
// the user left off in it (or the top of their playlist).
function entryPoint(s) {
  if (state.live && !s.virtual) return locate(s, estServerNow());
  const p = posAll[s.id];
  const saved = p && s.byTid.get(p.tid);
  const t = saved || playlistFor(s)[0];
  return { index: s.tracks.indexOf(t), offset: saved ? Math.max(0, Math.min(p.t || 0, t.dur - 1)) : 0 };
}
function updateLiveUI() {
  const virtual = !!(state.current && state.current.virtual);
  liveBtn.hidden = virtual; // My Station has no broadcast — the pill doesn't apply
  liveLabel.textContent = state.live ? 'LIVE' : 'GO LIVE';
  liveBtn.title = state.live ? 'Live broadcast' : 'Return to the live broadcast';
  document.body.classList.toggle('personal', !state.live || virtual);
}
function goPersonal() {
  if (!state.live || (state.current && state.current.virtual)) return;
  state.live = false;
  try { localStorage.setItem(MODE_KEY, 'personal'); } catch { /* ignore */ }
  updateLiveUI();
  updateQueue();
}
function goLive() {
  if (!state.live) {
    state.live = true;
    try { localStorage.setItem(MODE_KEY, 'live'); } catch { /* ignore */ }
    updateLiveUI();
    updateQueue();
  }
  tuneIn();
}
// Whether the CURRENT station is actually broadcasting live right now. "My
// Station" is a personal cross-station mix — it has no schedule of its own,
// so it's always effectively personal regardless of the global live/personal
// flag (which belongs to the real stations and shouldn't be disturbed by it).
function liveActive() {
  return state.live && !!state.current && !state.current.virtual;
}

// ----- "My Station": a personal cross-station mix (name, color, own tracklist) -----
// Membership (which tracks + their base/insertion order) lives in its own
// localStorage key. Custom reordering, hiding and shuffle within it reuse the
// EXACT same per-station cfgAll system as real stations (keyed by 'my-station'),
// so no separate logic is needed for those — only membership is special.
const MY_KEY = 'forza:my', MY_ID = 'my-station';
const MY_PRESETS = [
  ['#ff9d4d', '#ff4d94'], ['#4fe6d2', '#57c8ff'], ['#ff5cce', '#57d6ff'],
  ['#a64dff', '#ff4dd0'], ['#ff3a72', '#ff6a4d'], ['#e9ef3a', '#f2c62a'],
  ['#34c6ff', '#2f63ff'], ['#5ed840', '#23b46a'],
];
function loadMy() {
  try { return JSON.parse(localStorage.getItem(MY_KEY)) || {}; } catch { return {}; }
}
function saveMy(cfg) {
  try { localStorage.setItem(MY_KEY, JSON.stringify(cfg)); } catch { /* quota / private mode */ }
}
function glyphFor(name) {
  const words = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'MY';
  return words.length === 1 ? words[0].slice(0, 2).toUpperCase() : (words[0][0] + words[1][0]).toUpperCase();
}
function buildMyStation() {
  const cfg = loadMy();
  const tracks = (cfg.tids || []).map((tid) => state.allTracksByTid.get(tid)).filter(Boolean);
  const name = cfg.name || 'My Station';
  return {
    id: MY_ID, name, tagline: 'YOUR STATION', virtual: true,
    color: cfg.color || MY_PRESETS[0][0], color2: cfg.color2 || MY_PRESETS[0][1],
    glyph: glyphFor(name), freq: null, logo: null,
    tracks, byTid: new Map(tracks.map((t) => [t.tid, t])), total: 0,
  };
}
// Add/update/remove the virtual station in state.stations as its membership
// crosses 0 <-> 1+ tracks, keeping stationIndex / state.current consistent.
// Called after every membership/name/color change.
function refreshMyStation() {
  const hasTracks = !!(loadMy().tids || []).length;
  const idx = state.stations.findIndex((s) => s.virtual);
  const wasCurrent = !!(state.current && state.current.virtual);
  if (hasTracks) {
    const my = buildMyStation();
    if (idx >= 0) state.stations[idx] = my; else state.stations.push(my);
    if (wasCurrent) state.current = my;
  } else if (idx >= 0) {
    state.stations.splice(idx, 1);
  }
  buildDots();
  if (state.current) state.stationIndex = state.stations.indexOf(state.current);
  if (wasCurrent && !hasTracks && state.stations.length) {
    // The station we were looking at just lost its last track — hop off it.
    const wasPlaying = document.body.classList.contains('playing');
    prepStation(state.stations[0]);
    if (wasPlaying) tuneIn();
  }
}
function myTidSet() { return new Set(loadMy().tids || []); }
function toggleMyTrack(tid) {
  const cfg = loadMy();
  const tids = cfg.tids ? cfg.tids.slice() : [];
  const i = tids.indexOf(tid);
  const added = i < 0;
  if (added) tids.push(tid); else tids.splice(i, 1);
  saveMy({ ...cfg, tids });
  refreshMyStation();
  return added;
}
function renameMyStation(name) {
  saveMy({ ...loadMy(), name: (name || '').trim().slice(0, 60) || 'My Station' });
  refreshMyStation();
}
function setMyColor(c, c2) {
  saveMy({ ...loadMy(), color: c, color2: c2 });
  refreshMyStation();
}
// Name/color editing lives right in the panel header, only for My Station.
function renderMyStationHead(s) {
  const isMy = !!(s && s.virtual);
  plStationEl.contentEditable = isMy ? 'true' : 'false';
  plStationEl.classList.toggle('editable-name', isMy);
  plColorsEl.hidden = !isMy;
  if (!isMy) { plColorsEl.replaceChildren(); return; }
  plColorsEl.replaceChildren();
  MY_PRESETS.forEach(([c, c2]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pl-swatch' + (s.color === c && s.color2 === c2 ? ' active' : '');
    b.style.background = `linear-gradient(135deg, ${c}, ${c2})`;
    b.setAttribute('aria-label', 'Set My Station color');
    b.addEventListener('click', () => {
      setMyColor(c, c2);
      const cur = state.current;
      if (cur && cur.virtual) { applyTheme(cur); renderMyStationHead(cur); }
    });
    plColorsEl.appendChild(b);
  });
}
plStationEl.addEventListener('blur', () => {
  if (plStationEl.contentEditable !== 'true') return;
  renameMyStation(plStationEl.textContent);
  const cur = state.current;
  if (cur && cur.virtual) {
    plStationEl.textContent = cur.name;
    renderStationHeader(cur);
    buildDots();
  }
});
plStationEl.addEventListener('keydown', (e) => {
  if (plStationEl.contentEditable === 'true' && e.key === 'Enter') { e.preventDefault(); plStationEl.blur(); }
});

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
  if (gl) setGLColors(s);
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
  updateLiveUI();
  updateEmbedAvailability();
}
// My Station is a personal mix, not a real broadcast — embedding it on another
// site wouldn't mean anything (the embed widget always plays the live station).
function updateEmbedAvailability() {
  const btn = $('embedBtn');
  const virtual = !!(state.current && state.current.virtual);
  btn.disabled = virtual;
  btn.title = virtual ? "My Station is personal — embed isn't available for it" : '';
}
function renderItem(item, skipBump) {
  trackTitle.textContent = item.title || '—';
  trackArtist.textContent = item.artist || '';
  updateMediaSession(item);
  updateQueue();
  updatePlActive();
  if (!skipBump) { track.classList.remove('bump'); void track.offsetWidth; track.classList.add('bump'); }
}
// Upcoming track + the couple that just played (the schedule is a fixed loop).
function updateQueue() {
  const s = state.current;
  if (!s || !s.tracks.length) return;
  if (!state.live) {
    // Personal mode: neighbours come from the user's playlist, not the schedule.
    const pl = playlistFor(s);
    const pos = Math.max(0, pl.indexOf(s.tracks[state.index]));
    qNext.textContent = cfgFor(s.id).sh ? '· shuffle ·' : label(pl[mod(pos + 1, pl.length)]);
    qRecent.replaceChildren();
    for (let k = 1; k <= 2; k++) {
      const row = document.createElement('div');
      row.className = 'q-row';
      row.textContent = label(pl[mod(pos - k, pl.length)]);
      qRecent.appendChild(row);
    }
    return;
  }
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
  set('play', togglePlay);
  set('pause', () => audio.pause());
  set('nexttrack', () => stepTrack(1));
  set('previoustrack', () => stepTrack(-1));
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
  const { index, offset } = entryPoint(s);
  state.index = index;
  state.loadedIndex = -1;
  state.pendingOffset = offset;
  renderItem(s.tracks[index], true);
  paintShuffle();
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
  savePos(); // remember where we were in the station we're leaving (personal mode)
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
    const loc = entryPoint(target);
    state.index = loc.index;
    state.loadedIndex = -1;
    state.pendingOffset = loc.offset;
    renderItem(target.tracks[loc.index], true);
    paintShuffle();
    if (!plPanel.hidden) renderPlPanel();

    np.classList.remove('leave-left', 'leave-right');
    np.classList.add(dir > 0 ? 'enter-right' : 'enter-left');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      np.classList.remove('enter-left', 'enter-right');
      state.switching = false;
    }));

    if (wasPlaying) { if (liveActive()) tuneIn(); else playTrack(loc.index, loc.offset); }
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
let asleep = false; // sleep timer fired → block every auto-resume until wake()
function tuneIn() {
  const s = state.current;
  if (!s) return;
  const { index, offset } = locate(s, estServerNow());
  playTrack(index, offset);
}
function playTrack(index, offset) {
  if (asleep) return; // sleeping — nothing may restart playback
  const s = state.current;
  const t = s && s.tracks[index];
  if (!t) return;
  state.index = index;
  state.loadedIndex = index;
  state.pendingOffset = 0;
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
  if (asleep) return;
  if (sleepMode === 'eot') { goToSleep(); return; } // end-of-track sleep (unknown-duration path)
  const s = state.current;
  if (!s) return;
  if (!liveActive()) { stepTrack(1); return; } // personal mode: advance the user's playlist
  let { index, offset } = locate(s, estServerNow());
  if (index === state.index) { index = (state.index + 1) % s.tracks.length; offset = 0; }
  playTrack(index, offset);
}
function onError() {
  if (asleep) return;
  const s = state.current;
  if (!s || !audio.src) return;
  const now = Date.now();
  state.errCount = now - state.errAt < 5000 ? state.errCount + 1 : 0;
  state.errAt = now;
  if (state.errCount > s.tracks.length) return;
  // Paced retry: an immediate retry loop hammers the CDN with dozens of
  // requests per second when the network is down.
  setTimeout(() => {
    if (state.current !== s) return;
    if (liveActive()) playTrack((state.index + 1) % s.tracks.length, 0);
    else stepTrack(1);
  }, 1000);
}

// ----- personal transport (play/pause, prev/next, seek) -----
function resumePersonal() {
  const s = state.current;
  if (!s) return;
  if (state.loadedIndex === state.index && audio.src) {
    ensureGraph();
    const p = audio.play();
    if (p && p.catch) p.catch(() => { /* blocked until a user gesture */ });
  } else {
    playTrack(state.index, state.pendingOffset || 0);
  }
}
function togglePlay() {
  if (asleep) { wake(); return; }
  if (document.body.classList.contains('playing')) { audio.pause(); return; }
  if (!state.current) return;
  if (liveActive()) tuneIn(); else resumePersonal();
}
function stepTrack(dir) {
  const s = state.current;
  if (!s) return;
  goPersonal();
  // Standard player behaviour: "prev" a few seconds into a track restarts it.
  if (dir < 0 && state.loadedIndex === state.index && (audio.currentTime || 0) > 3) {
    try { audio.currentTime = 0; return; } catch { /* fall through to the jump */ }
  }
  const pl = playlistFor(s);
  const cur = s.tracks[state.index];
  let next;
  if (cfgFor(s.id).sh && pl.length > 1) {
    do { next = pl[Math.floor(Math.random() * pl.length)]; } while (next === cur);
  } else {
    const pos = pl.indexOf(cur);
    next = pl[mod((pos < 0 && dir < 0 ? 0 : pos) + dir, pl.length)];
  }
  playTrack(s.tracks.indexOf(next), 0);
}
function paintShuffle() {
  shufBtn.classList.toggle('on', !!(state.current && cfgFor(state.current.id).sh));
}
// Seek: scrubbing takes you off-air (a synced broadcast can't be rewound).
let seeking = false;
function seekAt(clientX) {
  const s = state.current;
  const t = s && s.tracks[state.index];
  if (!t) return;
  const r = progressEl.getBoundingClientRect();
  const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  goPersonal();
  const target = frac * t.dur;
  if (state.loadedIndex === state.index && audio.readyState > 0) {
    try { audio.currentTime = target; } catch { state.pendingOffset = target; }
  } else {
    state.pendingOffset = target; // committed on pointerup
  }
}
progressEl.addEventListener('pointerdown', (e) => {
  if (asleep) return;
  seeking = true;
  try { progressEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  seekAt(e.clientX);
  e.preventDefault();
});
progressEl.addEventListener('pointermove', (e) => { if (seeking) seekAt(e.clientX); });
function endSeek() {
  if (!seeking) return;
  seeking = false;
  // Track wasn't loaded (we were stopped, or came off live) — start it there now.
  if (state.loadedIndex !== state.index || !(audio.readyState > 0)) {
    playTrack(state.index, state.pendingOffset || 0);
  }
  savePos();
}
progressEl.addEventListener('pointerup', endSeek);
progressEl.addEventListener('pointercancel', endSeek);

// ----- visualizer -----
let vizW = 0, vizH = 0, dpr = 1;
let bgPulse = 0, bassAvg = 0, lastPulseVar = -1;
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

// ----- WebGL flowing "liquid" gradient background -----
const GL_FS = `precision highp float;
uniform vec2 u_res; uniform float u_time; uniform vec3 u_c1; uniform vec3 u_c2; uniform float u_warp; uniform float u_day;
vec2 hash(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return -1.0+2.0*fract(sin(p)*43758.5453123);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.0-2.0*f);
 return mix(mix(dot(hash(i),f),dot(hash(i+vec2(1.0,0.0)),f-vec2(1.0,0.0)),u.x),
            mix(dot(hash(i+vec2(0.0,1.0)),f-vec2(0.0,1.0)),dot(hash(i+vec2(1.0,1.0)),f-vec2(1.0,1.0)),u.x),u.y);}
float fbm(vec2 p){float v=0.0,a=0.5;for(int i=0;i<3;i++){v+=a*noise(p);p*=2.0;a*=0.5;}return v;}
void main(){
 vec2 uv=gl_FragCoord.xy/u_res;
 vec2 p=uv;p.x*=u_res.x/u_res.y;p*=1.8;
 float t=u_time*0.035;
 float w=2.5*u_warp;
 vec2 q=vec2(fbm(p+vec2(0.0,t)),fbm(p+vec2(5.2,1.3)-t));
 vec2 r=vec2(fbm(p+w*q+vec2(1.7,9.2)+t*0.6),fbm(p+w*q+vec2(8.3,2.8)-t*0.4));
 float f=clamp(fbm(p+w*r)*0.5+0.5,0.0,1.0);
 float m=clamp(length(r)*0.7,0.0,1.0);
 vec3 col=mix(u_c1,u_c2,smoothstep(0.25,0.85,f));
 col=mix(col,(u_c1+u_c2)*0.5,m*0.4);
 col*=0.18+0.66*f;
 // Time-of-day mood (u_day: 0=deep night, 1=bright day) — Horizon-style cycle.
 // Night = cooler + dimmer (calm); day = warmer + brighter (energetic). Beat
 // reaction is untouched (it lives in flow speed, not here).
 col*=mix(vec3(0.86,0.94,1.14),vec3(1.10,1.01,0.88),u_day);
 col*=mix(0.72,1.14,u_day);
 col*=smoothstep(0.95,0.25,length(uv-0.5));
 col+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.545)-0.5)*0.012;
 gl_FragColor=vec4(col,1.0);
}`;
let gl = null, glProg = null, glTime = 0, glLast = 0, glSpeed = 1, glWarp = 1;
let glDay = 1, glDayTarget = 1; // time-of-day mood: 0 = deep night, 1 = bright day
const glU = {};
const glC = [0.2, 0.95, 0.77, 0.17, 0.71, 1.0];
const glTarget = glC.slice();
function hexTo01(h) { const c = hexToRgb(h); return [c[0] / 255, c[1] / 255, c[2] / 255]; }
function glShader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
}
function initGL() {
  try {
    gl = glCanvas.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) { gl = null; return false; }
    const vs = glShader(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.0,1.0);}');
    const fs = glShader(gl.FRAGMENT_SHADER, GL_FS);
    if (!vs || !fs) { gl = null; return false; }
    glProg = gl.createProgram(); gl.attachShader(glProg, vs); gl.attachShader(glProg, fs); gl.linkProgram(glProg);
    if (!gl.getProgramParameter(glProg, gl.LINK_STATUS)) { gl = null; return false; }
    gl.useProgram(glProg);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const lp = gl.getAttribLocation(glProg, 'p'); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0);
    for (const k of ['res', 'time', 'c1', 'c2', 'warp', 'day']) glU[k] = gl.getUniformLocation(glProg, 'u_' + k);
    sizeGL();
    if (state.current) setGLColors(state.current);
    document.body.classList.add('gl-active');
    return true;
  } catch { gl = null; return false; }
}
function sizeGL() {
  if (!gl) return;
  // The liquid gradient is soft, so it upscales invisibly — render at reduced
  // resolution and cap it so 4K screens don't pay the full fbm cost per pixel.
  const scale = Math.min(0.55, 1100 / Math.max(1, window.innerWidth));
  glCanvas.width = Math.max(2, Math.round(window.innerWidth * scale));
  glCanvas.height = Math.max(2, Math.round(window.innerHeight * scale));
  gl.viewport(0, 0, glCanvas.width, glCanvas.height);
}
function setGLColors(s) {
  const a = hexTo01(s.color), b = hexTo01(s.color2);
  glTarget[0] = a[0]; glTarget[1] = a[1]; glTarget[2] = a[2];
  glTarget[3] = b[0]; glTarget[4] = b[1]; glTarget[5] = b[2];
}
function drawGL(pulse, energy) {
  if (!gl) return;
  const now = performance.now();
  const dt = glLast ? Math.min(0.05, (now - glLast) / 1000) : 0; // clamp to avoid jumps after a hidden tab
  glLast = now;
  // The beat drives MOTION, not brightness. Asymmetric slew on flow speed: the
  // attack is fast (a kick reads as a real punch) but finite — no frame-to-frame
  // teleport; the release is slow so it breathes back down. The slow bass energy
  // keeps the flow visibly alive BETWEEN kicks. Warp follows only that slow
  // energy: warp changes reshape the whole fbm pattern, so per-beat warp = jitter.
  const p = state.reactOff ? 0 : (pulse || 0);
  const e = state.reactOff ? 0 : (energy || 0);
  const sT = 1.0 + e * 2.0 + p * 7.0;
  glSpeed += (sT - glSpeed) * (sT > glSpeed ? 0.25 : 0.10);
  glWarp += (1.0 + e * 0.5 - glWarp) * 0.02;
  glTime += dt * glSpeed;
  for (let i = 0; i < 6; i++) glC[i] += (glTarget[i] - glC[i]) * 0.05;
  glDay += (glDayTarget - glDay) * 0.03; // slow morph on day↔night toggle / clock drift
  gl.uniform2f(glU.res, glCanvas.width, glCanvas.height);
  gl.uniform1f(glU.time, glTime);
  gl.uniform1f(glU.warp, glWarp);
  gl.uniform1f(glU.day, glDay);
  gl.uniform3f(glU.c1, glC[0], glC[1], glC[2]);
  gl.uniform3f(glU.c2, glC[3], glC[4], glC[5]);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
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
  } else if (liveActive()) {
    const loc = locate(s, estServerNow());
    if (loc.index !== state.index && !state.switching) {
      state.index = loc.index;
      renderItem(s.tracks[loc.index]);
    }
    cur = loc.offset;
    dur = s.tracks[loc.index].dur;
  } else {
    // Personal mode, paused: the position is wherever the user left it.
    const t = s.tracks[state.index];
    if (!t) return;
    cur = state.loadedIndex === state.index ? (audio.currentTime || 0) : (state.pendingOffset || 0);
    dur = t.dur;
  }
  // Quantize/diff DOM writes — identical values every frame still cost style recalc.
  progressFill.style.width = (Math.round(Math.max(0, Math.min(100, (cur / dur) * 100)) * 10) / 10) + '%';
  const tN = fmt(cur), tD = fmt(dur);
  if (timeNow.textContent !== tN) timeNow.textContent = tN;
  if (timeDur.textContent !== tD) timeDur.textContent = tD;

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
    target = Math.min(1, Math.max(0, (bass - bassAvg) * 6.5));
  } else {
    bassAvg = 0;
  }
  // Quick attack, moderate release: each kick is a distinct surge, but rounded
  // enough that the background never twitches.
  bgPulse += (target > bgPulse ? 0.3 : 0.14) * (target - bgPulse);
  if (gl) {
    drawGL(bgPulse, bassAvg);
  } else {
    // CSS-blob fallback reads --pulse; quantize so no-op frames skip style recalc.
    const q = Math.round(bgPulse * 100) / 100;
    if (q !== lastPulseVar) {
      lastPulseVar = q;
      document.documentElement.style.setProperty('--pulse', q);
    }
  }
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

// ----- time-of-day theme (Horizon-style day/night mood for the background) -----
const ICON_SUN = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4.2"/><line x1="12" y1="2.5" x2="12" y2="4.5"/><line x1="12" y1="19.5" x2="12" y2="21.5"/><line x1="2.5" y1="12" x2="4.5" y2="12"/><line x1="19.5" y1="12" x2="21.5" y2="12"/><line x1="5.2" y1="5.2" x2="6.6" y2="6.6"/><line x1="17.4" y1="17.4" x2="18.8" y2="18.8"/><line x1="5.2" y1="18.8" x2="6.6" y2="17.4"/><line x1="17.4" y1="6.6" x2="18.8" y2="5.2"/></svg>';
const ICON_MOON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.2A8 8 0 0 1 9.8 3.5a7 7 0 1 0 10.7 10.7z"/></svg>';
const THEME_MODES = ['night', 'day'];
let themeMode = 'night';

// Plain day/night toggle (no auto/clock mode). d = 1 day, 0 night.
function applyTod(snap) {
  const d = themeMode === 'day' ? 1 : 0;
  glDayTarget = d;
  if (snap) glDay = d;
  themeBtn.innerHTML = d ? ICON_SUN : ICON_MOON;
  const lbl = d ? 'Theme: Day' : 'Theme: Night';
  themeBtn.title = lbl;
  themeBtn.setAttribute('aria-label', lbl);
  // Non-GL fallback can't read u_day — dim the CSS blobs by the same rough range.
  document.documentElement.style.setProperty('--tod-bright', (0.72 + 0.42 * d).toFixed(3));
}
function setupTheme() {
  const saved = localStorage.getItem('forza:tod');
  themeMode = THEME_MODES.includes(saved) ? saved : 'night';
  applyTod(true);
  themeBtn.addEventListener('click', () => {
    themeMode = themeMode === 'day' ? 'night' : 'day';
    localStorage.setItem('forza:tod', themeMode);
    applyTod(false);
  });
}

// ----- "listening now" counter (Pages Function /api/listeners; hides if absent) -----
const listenersEl = $('listeners');
const lcNum = $('lcNum');
const lcDelta = $('lcDelta');
const lcFlags = $('lcFlags');
let listenersDead = false;
let listenerId = sessionStorage.getItem('forza:lid');
if (!listenerId) {
  listenerId = Math.random().toString(36).slice(2) + Date.now().toString(36);
  sessionStorage.setItem('forza:lid', listenerId);
}

// Tween the number up/down instead of snapping.
let lcCur = 0, lcRAF = 0;
function animateCount(to) {
  cancelAnimationFrame(lcRAF);
  if (to === Math.round(lcCur)) { lcCur = to; lcNum.textContent = to; return; }
  const from = lcCur, start = performance.now(), dur = 650;
  const step = (t) => {
    const p = Math.min(1, (t - start) / dur);
    lcCur = from + (to - from) * (1 - Math.pow(1 - p, 3));
    lcNum.textContent = Math.round(lcCur);
    if (p < 1) lcRAF = requestAnimationFrame(step); else { lcCur = to; lcNum.textContent = to; }
  };
  lcRAF = requestAnimationFrame(step);
}

// Net change over ~the last minute ("+3" / "-1"); needs a sample ≥45s old.
const lcSamples = [];
function updateDelta(n) {
  const now = Date.now();
  lcSamples.push({ t: now, n });
  while (lcSamples.length > 8) lcSamples.shift();
  let ref = null;
  for (const s of lcSamples) if (now - s.t >= 45000) ref = s;
  const d = ref ? n - ref.n : 0;
  lcDelta.className = 'lc-delta' + (d > 0 ? ' up' : d < 0 ? ' down' : '');
  lcDelta.textContent = d > 0 ? `▲ +${d}` : d < 0 ? `▼ ${d}` : '';
}

// Country flags (images from flagcdn — emoji flags don't render on Windows).
function renderFlags(countries) {
  if (!Array.isArray(countries)) return;
  lcFlags.textContent = '';
  for (const { cc, n } of countries) {
    if (!/^[A-Za-z]{2}$/.test(cc || '')) continue;
    const lc = cc.toLowerCase();
    const chip = document.createElement('span');
    chip.className = 'lc-flag';
    const img = document.createElement('img');
    img.src = `https://flagcdn.com/20x15/${lc}.png`;
    img.srcset = `https://flagcdn.com/40x30/${lc}.png 2x`;
    img.width = 20; img.height = 15; img.alt = cc; img.loading = 'lazy';
    img.onerror = () => { const t = document.createElement('span'); t.className = 'lc-cc'; t.textContent = cc; chip.replaceChild(t, img); };
    const num = document.createElement('i');
    num.textContent = n;
    chip.append(img, num);
    lcFlags.append(chip);
  }
}

let lcLast = 0;
async function pingListeners() {
  if (listenersDead || document.visibilityState === 'hidden') return;
  const playing = document.body.classList.contains('playing');
  try {
    if (playing) {
      fetch('/api/listeners', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: listenerId }),
        keepalive: true,
      }).catch(() => {});
    }
    const r = await fetch('/api/listeners', { cache: 'no-store' });
    if (r.status === 404 || r.status === 501) { listenersDead = true; return; } // not deployed/bound
    if (!r.ok) throw 0;
    const data = await r.json();
    // KV propagation can lag a few seconds — if we're playing, we count for sure.
    const shown = Math.max(data.n | 0, playing ? 1 : 0);
    listenersEl.hidden = shown < 1;
    if (shown >= 1) {
      if (shown > lcLast) {
        listenersEl.classList.add('bump');
        setTimeout(() => listenersEl.classList.remove('bump'), 600);
      }
      lcLast = shown;
      animateCount(shown);
      updateDelta(shown);
      renderFlags(data.countries);
    }
  } catch { /* transient network error — keep the last shown value */ }
}
setInterval(pingListeners, 30000);

// ----- suggest-a-track modal (POST /api/suggest; falls back to mailto) -----
const suggestModal = $('suggestModal');
const suggestText = $('suggestText');
const suggestContact = $('suggestContact');
const suggestSend = $('suggestSend');
const suggestStatus = $('suggestStatus');
function openSuggest() {
  suggestStatus.textContent = '';
  suggestModal.hidden = false;
  suggestText.focus();
}
function closeSuggest() { suggestModal.hidden = true; }
$('suggestBtn').addEventListener('click', openSuggest);
suggestModal.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) closeSuggest();
});
suggestSend.addEventListener('click', async () => {
  const text = suggestText.value.trim();
  if (!text) { suggestText.focus(); return; }
  suggestSend.disabled = true;
  suggestStatus.textContent = 'Sending…';
  try {
    const r = await fetch('/api/suggest', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, contact: suggestContact.value.trim() }),
    });
    if (!r.ok) throw 0;
    suggestStatus.textContent = 'Got it — thanks! 🤘';
    suggestText.value = '';
    setTimeout(() => { closeSuggest(); suggestSend.disabled = false; }, 1400);
  } catch {
    // Endpoint missing (local dev / KV not bound yet) — hand off to email.
    suggestSend.disabled = false;
    suggestStatus.textContent = 'Opening your mail app…';
    location.href = 'mailto:ideas@forzaradio.com?subject=' + encodeURIComponent('Forza Radio: track suggestion')
      + '&body=' + encodeURIComponent(text);
  }
});

// ----- "embed this widget" modal (iframe snippet for the current station) -----
const embedModal = $('embedModal');
const embedCode = $('embedCode');
const embedCopy = $('embedCopy');
const embedStatus = $('embedStatus');
const EMBED_ORIGIN = 'https://forzaradio.com'; // always the public origin, not a preview host
function embedSnippet() {
  const id = state.current && state.current.id;
  const q = id ? '?station=' + encodeURIComponent(id) : '';
  return `<iframe src="${EMBED_ORIGIN}/embed${q}"\n        width="460" height="120" style="border:0;border-radius:18px;overflow:hidden"\n        title="Forza Radio" allow="autoplay" loading="lazy"></iframe>`;
}
function openEmbed() {
  embedStatus.textContent = '';
  embedCode.value = embedSnippet();
  embedModal.hidden = false;
  embedCode.focus();
  embedCode.select();
}
function closeEmbed() { embedModal.hidden = true; }
$('embedBtn').addEventListener('click', openEmbed);
embedModal.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeEmbed(); });
embedCopy.addEventListener('click', async () => {
  embedCode.focus();
  embedCode.select();
  try {
    await navigator.clipboard.writeText(embedCode.value);
    embedStatus.textContent = 'Copied! 🤘';
  } catch {
    try { document.execCommand('copy'); embedStatus.textContent = 'Copied!'; }
    catch { embedStatus.textContent = 'Press Ctrl+C to copy'; }
  }
});

// ----- sleep timer (fades the music out, then puts the whole site to sleep) -----
const sleepBtn = $('sleepBtn');
const sleepMenu = $('sleepMenu');
const sleepBadge = $('sleepBadge');
const sleepOff = $('sleepOff');
const sleepOverlay = $('sleepOverlay');
let sleepMode = null;   // null | 'timer' | 'eot'
let sleepDeadline = 0;  // ms epoch the timer fires (0 = unknown, e.g. end-of-track)
let sleepTO = 0, sleepIV = 0, preSleepVol = 0.8;

function fmtRemain(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function updateSleepUI() {
  const active = sleepMode != null;
  sleepBtn.classList.toggle('on', active);
  sleepOff.hidden = !active;
  if (!active) { sleepBadge.hidden = true; sleepBtn.title = 'Sleep timer'; return; }
  if (sleepMode === 'eot' && !sleepDeadline) {
    sleepBadge.hidden = true; sleepBtn.title = 'Sleep at end of track'; return;
  }
  const rem = sleepDeadline - Date.now();
  sleepBadge.hidden = rem <= 0;
  sleepBadge.textContent = Math.max(1, Math.ceil(rem / 60000));
  sleepBtn.title = 'Sleep in ' + fmtRemain(rem);
}
function clearSleep() {
  clearTimeout(sleepTO); clearInterval(sleepIV);
  sleepMode = null; sleepDeadline = 0; sleepTO = 0; sleepIV = 0;
  updateSleepUI();
}
// Fade the music down, then pause. `asleep` is what keeps it off: every
// auto-resume path (onEnded / onError / visibility re-tune) bails while asleep.
function fadeAndPause(v0) {
  const start = performance.now(), dur = 4000;
  const step = (t) => {
    if (!asleep) return; // woken mid-fade — abort and leave volume to wake()
    const p = Math.min(1, (t - start) / dur);
    audio.volume = v0 * (1 - p);
    if (p < 1) requestAnimationFrame(step);
    else { audio.pause(); audio.volume = v0; } // restore level for the next play
  };
  requestAnimationFrame(step);
}
function goToSleep() {
  if (asleep) return;
  asleep = true;
  preSleepVol = audio.volume;
  clearSleep();          // timer consumed — reset the button/badge
  showSleepOverlay();
  fadeAndPause(preSleepVol);
}
function wake() {
  if (!asleep) return;
  asleep = false;
  hideSleepOverlay();
  audio.volume = preSleepVol; // in case we were woken mid-fade
  if (state.current) { if (liveActive()) tuneIn(); else resumePersonal(); }
}
function armTimer(ms) {
  sleepDeadline = Date.now() + ms;
  clearTimeout(sleepTO); sleepTO = setTimeout(goToSleep, ms);
  clearInterval(sleepIV); sleepIV = setInterval(updateSleepUI, 1000);
}
function startSleep(min) { sleepMode = 'timer'; armTimer(min * 60000); updateSleepUI(); }
function startSleepEOT() {
  // No timer: onEnded() fires goToSleep() the instant the current track ends,
  // before it would advance — clean, no next-track blip and no duration math.
  sleepMode = 'eot';
  updateSleepUI();
}
function showSleepOverlay() {
  sleepOverlay.hidden = false;
  requestAnimationFrame(() => sleepOverlay.classList.add('show'));
}
function hideSleepOverlay() {
  sleepOverlay.classList.remove('show');
  setTimeout(() => { if (!asleep) sleepOverlay.hidden = true; }, 600);
}
sleepOverlay.addEventListener('click', wake);
function openSleepMenu() { sleepMenu.hidden = false; sleepBtn.setAttribute('aria-expanded', 'true'); updateSleepUI(); }
function closeSleepMenu() { sleepMenu.hidden = true; sleepBtn.setAttribute('aria-expanded', 'false'); }
sleepBtn.addEventListener('click', (e) => { e.stopPropagation(); sleepMenu.hidden ? openSleepMenu() : closeSleepMenu(); });
sleepMenu.addEventListener('click', (e) => {
  const b = e.target.closest('.sleep-opt');
  if (!b) return;
  if (b.dataset.off !== undefined) clearSleep();
  else if (b.dataset.eot !== undefined) startSleepEOT();
  else if (b.dataset.min) startSleep(parseInt(b.dataset.min, 10));
  closeSleepMenu();
});
document.addEventListener('click', (e) => { if (!sleepMenu.hidden && !e.target.closest('.sleep-wrap')) closeSleepMenu(); });
document.addEventListener('keydown', (e) => {
  if (asleep) { if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); wake(); } return; }
  if (e.key === 'Escape' && !sleepMenu.hidden) closeSleepMenu();
});

// ----- PWA install prompt (footer "Install app", appears when the browser offers it) -----
const installBtn = $('installBtn');
const installSep = $('installSep');
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.hidden = false; installSep.hidden = false;
});
installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  try { await deferredPrompt.userChoice; } catch { /* dismissed */ }
  deferredPrompt = null;
  installBtn.hidden = true; installSep.hidden = true;
});
window.addEventListener('appinstalled', () => { installBtn.hidden = true; installSep.hidden = true; });

// ----- tracklist panel: view, pick, reorder (drag), hide, reset, share -----
const IC_GRIP = '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></svg>';
const IC_EYE = '<svg class="ic-eye" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/></svg>'
  + '<svg class="ic-eye-off" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z"/><line x1="4.5" y1="4.5" x2="19.5" y2="19.5"/></svg>';
const IC_STAR = '<svg class="ic-star" viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.4l2.75 5.75 6.15.72-4.6 4.28 1.24 6.1L12 17.1l-5.54 3.15 1.24-6.1-4.6-4.28 6.15-.72z"/></svg>';
const EDIT_HINT = 'Drag to reorder · the eye hides a track from your rotation';

function paintPlCount() {
  const s = state.current;
  if (!s) return;
  const hidden = (cfgFor(s.id).h || []).length;
  plCount.textContent = s.tracks.length + ' tracks' + (hidden ? ' · ' + hidden + ' hidden' : '');
}
function renderPlPanel() {
  const s = state.current;
  if (!s) return;
  plStationEl.textContent = s.name;
  paintPlCount();
  const hid = new Set(cfgFor(s.id).h || []);
  const mine = s.virtual ? null : myTidSet(); // null = "this whole list IS My Station"
  plList.replaceChildren();
  orderedTracks(s).forEach((t, i) => {
    const isMine = s.virtual || mine.has(t.tid);
    const li = document.createElement('li');
    li.className = 'pl-row' + (hid.has(t.tid) ? ' off' : '') + (isMine ? ' mine' : '');
    li.dataset.tid = t.tid;
    li.innerHTML = '<span class="pl-handle" aria-hidden="true">' + IC_GRIP + '</span>'
      + '<span class="pl-num">' + (i + 1) + '</span>'
      + '<span class="pl-eq" aria-hidden="true"><i></i><i></i><i></i></span>'
      + '<div class="pl-meta"><span class="pl-t"></span><span class="pl-a"></span></div>'
      + '<span class="pl-dur">' + fmt(t.dur) + '</span>'
      + '<button class="pl-star" type="button" aria-label="' + (isMine ? 'Remove from My Station' : 'Add to My Station') + '" title="' + (isMine ? 'Remove from My Station' : 'Add to My Station') + '">' + IC_STAR + '</button>'
      + '<button class="pl-eye" type="button" aria-label="Hide / show track">' + IC_EYE + '</button>';
    li.querySelector('.pl-t').textContent = t.title || '—';
    li.querySelector('.pl-a').textContent = t.artist || '';
    plList.appendChild(li);
  });
  updatePlActive();
  renderMyStationHead(s);
}
function updatePlActive() {
  if (plPanel.hidden) return;
  const s = state.current;
  const t = s && s.tracks[state.index];
  const cur = t ? t.tid : '';
  for (const row of plList.children) row.classList.toggle('active', row.dataset.tid === cur);
}
function openPl() {
  plPanel.hidden = false;
  renderPlPanel();
  listBtn.classList.add('on');
  void plPanel.offsetWidth; // flush styles so the slide-in transition actually runs
  plPanel.classList.add('open');
  const act = plList.querySelector('.active');
  if (act) act.scrollIntoView({ block: 'center' });
}
function closePl() {
  plPanel.classList.remove('open');
  listBtn.classList.remove('on');
  setEdit(false);
  setTimeout(() => { if (!plPanel.classList.contains('open')) plPanel.hidden = true; }, 330);
}
listBtn.addEventListener('click', () => { plPanel.hidden ? openPl() : closePl(); });
plClose.addEventListener('click', closePl);

function setEdit(on) {
  state.editMode = on;
  plPanel.classList.toggle('edit', on);
  plEditBtn.classList.toggle('on', on);
  plReset.hidden = !on;
  plSubText.textContent = on ? EDIT_HINT : '';
}
plEditBtn.addEventListener('click', () => setEdit(!state.editMode));
plReset.addEventListener('click', () => {
  const s = state.current;
  if (!s) return;
  saveCfg(s.id, {});
  paintShuffle();
  renderPlPanel();
  updateQueue();
});

plList.addEventListener('click', (e) => {
  const row = e.target.closest('.pl-row');
  const s = state.current;
  if (!row || !s) return;
  if (e.target.closest('.pl-eye')) {
    const c = { ...cfgFor(s.id) };
    const h = new Set(c.h || []);
    h.has(row.dataset.tid) ? h.delete(row.dataset.tid) : h.add(row.dataset.tid);
    c.h = [...h];
    if (!c.h.length) delete c.h;
    saveCfg(s.id, c);
    row.classList.toggle('off');
    paintPlCount();
    updateQueue();
    return;
  }
  if (e.target.closest('.pl-star')) {
    const wasVirtual = s.virtual;
    const added = toggleMyTrack(row.dataset.tid);
    if (wasVirtual) {
      // Removing a track from My Station's own list drops the row entirely
      // (unlike hide) — and may even redirect away if it was the last one.
      if (!plPanel.hidden) renderPlPanel();
    } else {
      row.classList.toggle('mine', added);
      row.querySelector('.pl-star').title = added ? 'Remove from My Station' : 'Add to My Station';
    }
    updateQueue();
    plFlash(added ? 'Added to My Station ★' : 'Removed from My Station');
    return;
  }
  if (state.editMode) return; // in edit mode rows are for arranging, not playing
  const t = s.byTid.get(row.dataset.tid);
  if (!t) return;
  goPersonal();
  playTrack(s.tracks.indexOf(t), 0);
});

// Reordering: pointer-based drag on the ≡ handle (HTML5 DnD is useless on touch).
let dragRow = null;
plList.addEventListener('pointerdown', (e) => {
  if (!state.editMode || !e.target.closest('.pl-handle')) return;
  dragRow = e.target.closest('.pl-row');
  dragRow.classList.add('dragging');
  try { plList.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  e.preventDefault();
});
plList.addEventListener('pointermove', (e) => {
  if (!dragRow) return;
  const r = plList.getBoundingClientRect();
  if (e.clientY < r.top + 34) plList.scrollTop -= 7;
  else if (e.clientY > r.bottom - 34) plList.scrollTop += 7;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const over = el && el.closest('.pl-row');
  if (!over || over === dragRow) return;
  const or = over.getBoundingClientRect();
  if (e.clientY < or.top + or.height / 2) plList.insertBefore(dragRow, over);
  else plList.insertBefore(dragRow, over.nextSibling);
});
function endDrag() {
  if (!dragRow) return;
  dragRow.classList.remove('dragging');
  dragRow = null;
  const s = state.current;
  if (!s) return;
  const c = { ...cfgFor(s.id) };
  c.o = [...plList.children].map((r) => r.dataset.tid);
  if (c.o.join() === s.tracks.map((t) => t.tid).join()) delete c.o; // back to default — store nothing
  saveCfg(s.id, c);
  renderPlPanel();
  updateQueue();
}
plList.addEventListener('pointerup', endDrag);
plList.addEventListener('pointercancel', endDrag);

// ----- share / restore a station setup as a URL (#m=..., no backend) -----
function buildShareUrl() {
  const s = state.current;
  const c = cfgFor(s.id);
  let payload;
  if (s.virtual) {
    // My Station carries no real folder to reference — the link IS the station:
    // its name, color and full member list, resolved by tid on the other end.
    const my = loadMy();
    payload = { v: 1, s: MY_ID, my: 1, name: my.name, color: my.color, color2: my.color2, tids: my.tids || [] };
    if (c.o) payload.o = c.o;
    if (c.h) payload.h = c.h;
  } else {
    payload = { v: 1, s: s.id };
    if (c.o) payload.o = c.o;
    if (c.h) payload.h = c.h;
  }
  if (c.sh) payload.sh = 1;
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return location.origin + '/#m=' + b64;
}
let plFlashTO = 0;
function plFlash(msg) {
  clearTimeout(plFlashTO);
  plSubText.textContent = msg;
  plFlashTO = setTimeout(() => { plSubText.textContent = state.editMode ? EDIT_HINT : ''; }, 3000);
}
plShare.addEventListener('click', async () => {
  if (!state.current) return;
  const url = buildShareUrl();
  try {
    await navigator.clipboard.writeText(url);
    plFlash('Link copied — it restores this station setup on any device');
  } catch {
    plFlash(url); // clipboard blocked — show the link for manual copying
  }
});
// A share link doubles as a backup: opening it re-imports the station config.
function importFromHash() {
  const m = location.hash && location.hash.match(/^#m=([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  let payload;
  try {
    payload = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))));
  } catch { return null; }
  const clean = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x.length <= 16).slice(0, 1000) : null);
  const c = {};
  const o = clean(payload.o);
  const h = clean(payload.h);
  if (o && o.length) c.o = o;
  if (h && h.length) c.h = h;
  if (payload.sh) c.sh = 1;
  if (payload.my) {
    // A shared My Station: recreate it locally from the tids it names (any
    // that no longer resolve on this manifest are silently dropped).
    const tids = clean(payload.tids) || [];
    const resolved = tids.filter((tid) => state.allTracksByTid.has(tid));
    if (!resolved.length) return null;
    const hex = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : undefined);
    saveMy({ name: typeof payload.name === 'string' ? payload.name.slice(0, 60) : undefined, color: hex(payload.color), color2: hex(payload.color2), tids: resolved });
    refreshMyStation();
    saveCfg(MY_ID, c);
    history.replaceState(null, '', location.pathname + location.search);
    return state.stations.find((x) => x.virtual) || null;
  }
  const s = state.stations.find((x) => x.id === payload.s);
  if (!s) return null;
  saveCfg(s.id, c);
  history.replaceState(null, '', location.pathname + location.search);
  return s;
}

// ----- events -----
audio.addEventListener('playing', () => {
  document.body.classList.add('playing');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
  pingListeners();
});
audio.addEventListener('pause', () => {
  document.body.classList.remove('playing');
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
  savePos();
});
audio.addEventListener('ended', onEnded);
audio.addEventListener('error', onError);

emblem.addEventListener('click', togglePlay);
playBtn.addEventListener('click', togglePlay);
prevTrackBtn.addEventListener('click', () => stepTrack(-1));
nextTrackBtn.addEventListener('click', () => stepTrack(1));
prevBtn.addEventListener('click', () => goToStation(state.stationIndex - 1, -1));
nextBtn.addEventListener('click', () => goToStation(state.stationIndex + 1, 1));
liveBtn.addEventListener('click', () => {
  if (!state.live) goLive();
  else if (state.current && !document.body.classList.contains('playing')) tuneIn();
});
shufBtn.addEventListener('click', () => {
  const s = state.current;
  if (!s) return;
  const c = { ...cfgFor(s.id) };
  if (c.sh) delete c.sh; else c.sh = 1;
  saveCfg(s.id, c);
  paintShuffle();
  goPersonal();
  updateQueue();
});
// Persist the personal position so a return visit resumes where you left off.
let lastPosSave = 0;
audio.addEventListener('timeupdate', () => {
  if (liveActive()) return;
  const now = Date.now();
  if (now - lastPosSave > 5000) { lastPosSave = now; savePos(); }
});
window.addEventListener('pagehide', savePos);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeSuggest(); closeEmbed(); if (!plPanel.hidden) closePl(); return; }
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
  if (!suggestModal.hidden || !embedModal.hidden) return; // don't switch stations behind a dialog
  if (e.key === 'ArrowLeft') goToStation(state.stationIndex - 1, -1);
  else if (e.key === 'ArrowRight') goToStation(state.stationIndex + 1, 1);
  else if (e.key === ' ') {
    e.preventDefault();
    togglePlay();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') pingListeners();
  if (document.visibilityState !== 'visible' || !document.body.classList.contains('playing')) return;
  if (!liveActive()) return; // personal playback has no schedule to drift from
  const s = state.current;
  if (!s) return;
  // Audio keeps playing in a background tab, so it usually stays in sync on its
  // own. Only re-tune if it actually drifted (e.g. the browser suspended it) —
  // otherwise re-seeking causes an audible jump on every tab switch.
  const { index, offset } = locate(s, estServerNow());
  if (index !== state.index || Math.abs((audio.currentTime || 0) - offset) > 3) tuneIn();
});
// Debounced: mobile browsers fire resize when the address bar hides/shows, and
// reallocating both canvases mid-scroll causes a visible hitch.
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { sizeViz(); sizeGL(); }, 150);
});

async function init() {
  if (IS_MOBILE) document.body.classList.add('is-mobile');
  sizeViz();
  requestAnimationFrame(loop);
  setupVolume();
  setupMediaSession();
  setupReact();
  setupTheme();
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
  // Stable per-track ids so user configs survive manifest rebuilds.
  state.stations.forEach((s) => {
    s.tracks.forEach((t) => { t.tid = tidOf(t.path); });
    s.byTid = new Map(s.tracks.map((t) => [t.tid, t]));
  });
  // Global lookup so My Station can pull tracks from any real station.
  state.allTracksByTid = new Map();
  state.stations.forEach((s) => { for (const [tid, t] of s.byTid) state.allTracksByTid.set(tid, t); });
  refreshMyStation(); // pick up a previously-built My Station, if any
  if (localStorage.getItem(MODE_KEY) === 'personal') state.live = false;
  sizeViz();
  state.stations.forEach((s) => { if (s.logo) { const img = new Image(); img.src = s.logo; } });
  initGL();
  const imported = importFromHash();
  const urlId = new URLSearchParams(location.search).get('station');
  const savedId = localStorage.getItem('forza:station');
  const initial = imported
    || state.stations.find((s) => s.id === urlId)
    || state.stations.find((s) => s.id === savedId)
    || state.stations[0];
  prepStation(initial);
  if (imported) openPl(); // show what the link just set up
  setInterval(syncClock, 30000);
  pingListeners();
}

// PWA: register on deployed sites only (skip localhost so dev edits aren't cached).
// The SW is network-first, so a normal refresh already shows the latest deploy.
// This also auto-reloads an ALREADY-OPEN tab once when a new SW takes over (a
// real update), without looping or reloading on a first-ever visit.
if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
  const hadController = !!navigator.serviceWorker.controller;
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing || !hadController) return; // skip the first-install claim
    refreshing = true;
    location.reload();
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

init();
