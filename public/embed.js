'use strict';
// Lean embeddable mini-player. Mirrors the main app's synced-broadcast core
// (EPOCH math + clock from the CDN `Date` header) so it plays exactly what the
// full site plays — but with NO Web Audio / visualizer (keeps it light, dodges
// cross-origin + mobile-background pitfalls; plain <audio> just plays).
(function () {
  var CFG = window.RADIO_CONFIG || {};
  var AUDIO_BASE = (CFG.audioBase || '/audio').replace(/\/$/, '');
  var MANIFEST_URL = '/manifest.json';
  var SITE = 'https://forzaradio.com/';

  var $ = function (id) { return document.getElementById(id); };
  var widget = $('widget'), audio = $('audio'), playBtn = $('playBtn'),
    logo = $('logo'), glyph = $('glyph'), stationEl = $('station'),
    titleEl = $('title'), artistEl = $('artist'), prevBtn = $('prev'),
    nextBtn = $('next'), openSite = $('openSite'), progressFill = $('progressFill');

  var state = { epoch: 0, clockOffset: 0, stations: [], current: null, idx: 0, index: -1, playing: false };

  var mod = function (n, m) { return ((n % m) + m) % m; };
  var now = function () { return Date.now() + state.clockOffset; };
  var srcFor = function (t) { return AUDIO_BASE + '/' + t.path; };

  function applyServerDate(h, rttMid) {
    if (!h) return;
    var s = Date.parse(h);
    if (!isNaN(s)) state.clockOffset = s + rttMid - Date.now();
  }
  // Pure function of the wall clock — same as the main app's locate().
  function locate(st, atMs) {
    var pos = mod(atMs / 1000 - state.epoch / 1000, st.total);
    var items = st.tracks, i = items.length - 1;
    for (var k = 0; k < items.length; k++) { if (pos < items[k].start) { i = k - 1; break; } }
    if (i < 0) i = 0;
    return { index: i, offset: pos - items[i].start };
  }

  function renderStation(s) {
    document.documentElement.style.setProperty('--accent', s.color);
    document.documentElement.style.setProperty('--accent2', s.color2);
    stationEl.textContent = s.name;
    glyph.textContent = s.glyph || '★';
    if (s.logo) {
      logo.src = s.logo;
      playBtn.classList.add('has-logo');
      playBtn.classList.toggle('logo-light', !!s.logoLight);
    } else {
      logo.removeAttribute('src');
      playBtn.classList.remove('has-logo', 'logo-light');
    }
    openSite.href = SITE + '?station=' + encodeURIComponent(s.id);
  }
  function renderItem(t) {
    titleEl.textContent = (t && t.title) || '—';
    artistEl.textContent = (t && t.artist) || '';
  }
  function setStation(s) {
    state.current = s;
    state.idx = state.stations.indexOf(s);
    renderStation(s);
    var loc = locate(s, now());
    state.index = loc.index;
    renderItem(s.tracks[loc.index]);
    if (state.playing) playTrack(loc.index, loc.offset);
  }
  function go(dir) {
    if (!state.stations.length) return;
    setStation(state.stations[mod(state.idx + dir, state.stations.length)]);
  }

  function playTrack(index, offset) {
    var s = state.current, t = s && s.tracks[index];
    if (!t) return;
    state.index = index;
    renderItem(t);
    audio.src = srcFor(t);
    var onMeta = function () {
      audio.removeEventListener('loadedmetadata', onMeta);
      if (offset > 0.2 && offset < t.dur - 0.2) { try { audio.currentTime = offset; } catch (e) { /* start at 0 */ } }
      var p = audio.play();
      if (p && p.catch) p.catch(function () { /* blocked until a user gesture */ });
    };
    audio.addEventListener('loadedmetadata', onMeta);
    audio.load();
  }
  function tuneIn() {
    var s = state.current;
    if (!s) return;
    var loc = locate(s, now());
    playTrack(loc.index, loc.offset);
  }
  function play() { state.playing = true; widget.classList.add('playing'); tuneIn(); }
  function pause() { state.playing = false; widget.classList.remove('playing'); audio.pause(); }
  function toggle() { if (state.playing) pause(); else play(); }

  audio.addEventListener('ended', function () {
    var s = state.current;
    if (!s) return;
    var loc = locate(s, now()), index = loc.index, offset = loc.offset;
    if (index === state.index) { index = (state.index + 1) % s.tracks.length; offset = 0; }
    playTrack(index, offset);
  });
  audio.addEventListener('play', function () { state.playing = true; widget.classList.add('playing'); });
  audio.addEventListener('pause', function () { if (!audio.ended) { state.playing = false; widget.classList.remove('playing'); } });

  playBtn.addEventListener('click', toggle);
  prevBtn.addEventListener('click', function () { go(-1); });
  nextBtn.addEventListener('click', function () { go(1); });

  // Progress bar — follows the live schedule even when idle, so the widget looks
  // alive (and tunes in mid-song the instant you hit play).
  function frame() {
    var s = state.current;
    if (s) {
      var cur, dur;
      if (state.playing) {
        cur = audio.currentTime || 0;
        dur = (s.tracks[state.index] || {}).dur || 1;
      } else {
        var loc = locate(s, now());
        if (loc.index !== state.index) { state.index = loc.index; renderItem(s.tracks[loc.index]); }
        cur = loc.offset;
        dur = s.tracks[loc.index].dur;
      }
      progressFill.style.width = Math.max(0, Math.min(100, (cur / dur) * 100)).toFixed(1) + '%';
    }
    requestAnimationFrame(frame);
  }

  function init() {
    var t0 = Date.now();
    fetch(MANIFEST_URL, { cache: 'no-store' }).then(function (r) {
      applyServerDate(r.headers.get('date'), (Date.now() - t0) / 2);
      return r.json();
    }).then(function (data) {
      state.epoch = data.epoch;
      state.stations = data.stations || [];
      if (!state.stations.length) { stationEl.textContent = 'Unavailable'; titleEl.textContent = ''; return; }
      var urlId = new URLSearchParams(location.search).get('station');
      var initial = null;
      for (var i = 0; i < state.stations.length; i++) { if (state.stations[i].id === urlId) { initial = state.stations[i]; break; } }
      setStation(initial || state.stations[0]);
      requestAnimationFrame(frame);
      // Re-sync the shared clock periodically (cheap HEAD).
      setInterval(function () {
        var u0 = Date.now();
        fetch(MANIFEST_URL, { method: 'HEAD', cache: 'no-store' })
          .then(function (r) { applyServerDate(r.headers.get('date'), (Date.now() - u0) / 2); })
          .catch(function () { /* keep previous offset */ });
      }, 30000);
    }).catch(function () { stationEl.textContent = 'Unavailable'; titleEl.textContent = ''; });
  }
  init();
})();
