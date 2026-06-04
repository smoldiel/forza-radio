import { parseFile } from 'music-metadata';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATION_META, STATION_ORDER, fallbackColors } from '../stations-config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Fixed broadcast epoch. "Now playing" is a pure function of the wall clock
// relative to this instant, so every listener — and every rebuild — resolves to
// the same point in the schedule. Do not change it casually.
export const EPOCH = Date.UTC(2024, 0, 1);

export const DEFAULTS = {
  soundtracksDir: process.env.SOUNDTRACKS_DIR || path.join(ROOT, 'forza-soundtracks'),
  cacheFile: path.join(ROOT, '.cache', 'durations.json'),
  publicDir: path.join(ROOT, 'public'),
};

const AUDIO_EXT = new Set(['.mp3', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.wav']);

function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function initials(name) {
  const words = name.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

// The downloader replaced characters illegal on Windows (\ / * ? : " < > |)
// with underscores. Recover the most common ones for display.
function prettify(s) {
  s = s.replace(/(\w)__(\w)/g, '$1::$2');        // TEKE__TEKE -> TEKE::TEKE
  s = s.replace(/_([^_]+)_/g, '“$1”'); // _phrase_   -> "phrase"
  s = s.replace(/(\w)_(\w)/g, '$1:$2');          // Nu_Logic   -> Nu:Logic
  s = s.replace(/_/g, '?');                       // trailing _ -> ?
  return s.trim();
}

function parseName(file) {
  const base = file.replace(/\.[^.]+$/, '');
  const idx = base.indexOf(' - ');
  if (idx === -1) return { artist: '', title: prettify(base) };
  return { artist: prettify(base.slice(0, idx)), title: prettify(base.slice(idx + 3)) };
}

const round3 = (n) => Math.round(n * 1000) / 1000;

// DJ clip filename -> display label, e.g. "01 - welcome.mp3" -> "Welcome".
function talkTitle(file) {
  const base = file.replace(/\.[^.]+$/, '').replace(/^\d+\s*[-_.]?\s*/, '').replace(/[-_]+/g, ' ').trim();
  return base ? base.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Station ID';
}

// Relative, URL-encoded path under the audio root. The client prepends a base
// (local dev server's /audio, or a CDN/R2 origin in production).
function relPath(folder, file) {
  return encodeURIComponent(folder) + '/' + encodeURIComponent(file);
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length || 1) }, worker));
  return out;
}

function loadCache(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; }
}

function saveCache(file, cache) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(cache));
  } catch (e) {
    console.warn('Could not write duration cache:', e.message);
  }
}

// Scan every station folder, parse artist/title, probe durations (cached) and
// compute cumulative start offsets. Returns the full manifest object.
export async function buildManifest(opts = {}) {
  const soundtracksDir = opts.soundtracksDir || DEFAULTS.soundtracksDir;
  const cacheFile = opts.cacheFile || DEFAULTS.cacheFile;

  let dirEntries;
  try {
    dirEntries = await fsp.readdir(soundtracksDir, { withFileTypes: true });
  } catch {
    throw new Error(`Soundtracks folder not found: ${soundtracksDir}`);
  }

  const folders = dirEntries
    .filter((e) => e.isDirectory() && !e.name.startsWith('_'))
    .map((e) => e.name);
  const ordered = [
    ...STATION_ORDER.filter((n) => folders.includes(n)),
    ...folders.filter((n) => !STATION_ORDER.includes(n)).sort((a, b) => a.localeCompare(b)),
  ];

  // Probe list: station tracks + optional DJ clips under _dj/<Station>/.
  const flat = [];
  for (const folder of ordered) {
    const files = (await fsp.readdir(path.join(soundtracksDir, folder)))
      .filter((f) => AUDIO_EXT.has(path.extname(f).toLowerCase()))
      .sort((a, b) => a.localeCompare(b));
    for (const file of files) {
      flat.push({
        station: folder, file, isTalk: false,
        full: path.join(soundtracksDir, folder, file),
        key: folder + '/' + file,
        path: relPath(folder, file),
      });
    }
  }

  const djRoot = path.join(soundtracksDir, '_dj');
  let djFolders = [];
  try {
    djFolders = (await fsp.readdir(djRoot, { withFileTypes: true }))
      .filter((e) => e.isDirectory()).map((e) => e.name);
  } catch { /* no DJ clips yet */ }
  for (const folder of djFolders) {
    const files = (await fsp.readdir(path.join(djRoot, folder)))
      .filter((f) => AUDIO_EXT.has(path.extname(f).toLowerCase()))
      .sort((a, b) => a.localeCompare(b));
    for (const file of files) {
      flat.push({
        station: folder, file, isTalk: true,
        full: path.join(djRoot, folder, file),
        key: '_dj/' + folder + '/' + file,
        path: relPath('_dj', folder) + '/' + encodeURIComponent(file),
      });
    }
  }

  const cache = loadCache(cacheFile);
  let probed = 0;
  console.log(`Scanning ${flat.length} tracks in ${ordered.length} stations...`);

  await mapPool(flat, 8, async (entry) => {
    const st = await fsp.stat(entry.full);
    const cached = cache[entry.key];
    if (cached && cached.size === st.size && cached.mtime === Math.round(st.mtimeMs)) {
      entry.dur = cached.dur;
      return;
    }
    let dur = 0;
    try {
      const md = await parseFile(entry.full, { duration: true });
      dur = md.format.duration || 0;
    } catch (e) {
      console.warn(`Could not read duration for ${entry.key}:`, e.message);
    }
    entry.dur = dur;
    cache[entry.key] = { dur, size: st.size, mtime: Math.round(st.mtimeMs) };
    if (++probed % 25 === 0) console.log(`  probed ${probed} new files...`);
  });

  if (probed > 0) {
    saveCache(cacheFile, cache);
    console.log(`  probed ${probed} new tracks (cached for next run).`);
  }

  const stations = [];
  for (const folder of ordered) {
    const meta = STATION_META[folder] || {};
    const fb = fallbackColors(folder);
    const songs = flat.filter((e) => e.station === folder && !e.isTalk);
    const talks = flat.filter((e) => e.station === folder && e.isTalk);
    if (songs.length === 0) continue;

    // Songs-only timeline. DJ clips are NOT in the timeline — they play OVER the
    // music as ducked "drops" (the client lowers the music while the DJ talks).
    const items = [];
    let start = 0;
    for (const e of songs) {
      const dur = e.dur && e.dur > 0 ? e.dur : 1;
      const { artist, title } = parseName(e.file);
      items.push({ artist, title, dur: round3(dur), start: round3(start), path: e.path });
      start += dur;
    }

    const djClips = talks.map((e) => ({
      path: e.path,
      dur: round3(e.dur && e.dur > 0 ? e.dur : 1),
      title: talkTitle(e.file),
    }));

    stations.push({
      id: slug(folder),
      name: folder,
      tagline: meta.tagline || '',
      freq: meta.freq || null,
      color: meta.color || fb.color,
      color2: meta.color2 || meta.color || fb.color2,
      glyph: meta.glyph || initials(folder),
      logo: meta.logo || null,
      logoLight: meta.logoLight || false,
      count: songs.length,
      total: round3(start),
      tracks: items,
      djClips,
    });
  }

  return { epoch: EPOCH, generatedAt: Date.now(), stations };
}
