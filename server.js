// Local development server. It regenerates public/manifest.json from the
// soundtrack folders, serves the static frontend, and serves the audio from
// /audio with byte-range support — so `npm start` mirrors production exactly,
// except production reads a committed manifest.json and streams audio from a CDN.
import express from 'express';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { buildManifest, DEFAULTS } from './lib/scan.js';

const PORT = Number(process.env.PORT) || 8080;
const { soundtracksDir, publicDir } = DEFAULTS;

const app = express();
app.disable('x-powered-by');

app.get('/healthz', (req, res) => res.json({ ok: true }));

// Dev-only in-memory mirrors of the Cloudflare Pages Functions in functions/api/
// (prod uses KV; see DEPLOY.md). Keeps the listeners counter and the suggest
// form fully working on localhost.
app.use(express.json());
const pings = new Map(); // listener id -> { exp, c } (c = страна; в dev — случайная)
const suggestions = [];
const DEV_CC = ['DE', 'US', 'GB', 'FR', 'JP', 'BR', 'PL', 'RU', 'UA', 'CA', 'NL', 'ES'];
app.post('/api/listeners', (req, res) => {
  const id = String((req.body && req.body.id) || '');
  if (!/^[a-z0-9]{8,40}$/.test(id)) return res.status(400).end();
  const prev = pings.get(id);
  const c = prev ? prev.c : DEV_CC[Math.floor(Math.random() * DEV_CC.length)];
  pings.set(id, { exp: Date.now() + 120000, c });
  res.status(204).end();
});
app.get('/api/listeners', (req, res) => {
  const now = Date.now();
  for (const [id, v] of pings) if (v.exp < now) pings.delete(id);
  const counts = {};
  for (const v of pings.values()) counts[v.c] = (counts[v.c] || 0) + 1;
  const countries = Object.entries(counts)
    .sort((a, b) => b[1] - a[1]).slice(0, 6).map(([cc, n]) => ({ cc, n }));
  res.set('cache-control', 'no-store').json({ n: pings.size, countries });
});
app.post('/api/suggest', (req, res) => {
  const text = String((req.body && req.body.text) || '').trim().slice(0, 500);
  if (!text) return res.status(400).end();
  const contact = String((req.body && req.body.contact) || '').trim().slice(0, 120);
  suggestions.push({ text, contact, at: new Date().toISOString() });
  console.log('Suggestion:', text, contact ? `(${contact})` : '');
  res.status(204).end();
});
app.get('/api/suggest', (req, res) => res.json(suggestions));

// With no local soundtracks, stream only known manifest entries from the
// production bucket. Same-origin playback lets Web Audio analyse them in dev.
let remoteTracks = new Set();
app.get('/audio/*', (req, res, next) => {
  const file = req.path.slice('/audio/'.length);
  if (!remoteTracks.has(file)) return next();
  const headers = req.headers.range ? { range: req.headers.range } : {};
  const upstream = https.request({
    hostname: 'audio.forzaradio.com', path: '/' + file, method: req.method, headers,
  }, (track) => {
    for (const name of ['content-type', 'content-length', 'accept-ranges', 'content-range', 'etag', 'last-modified']) {
      if (track.headers[name]) res.set(name, track.headers[name]);
    }
    res.status(track.statusCode);
    track.on('error', () => res.destroy());
    track.pipe(res);
  });
  upstream.setTimeout(30000, () => upstream.destroy(new Error('Audio timeout')));
  upstream.on('error', () => {
    if (!res.headersSent) res.sendStatus(502);
    else res.destroy();
  });
  res.on('close', () => upstream.destroy());
  upstream.end();
});

app.use(
  '/audio',
  express.static(soundtracksDir, {
    fallthrough: false,
    immutable: true,
    maxAge: '7d',
    setHeaders: (res) => res.set('Accept-Ranges', 'bytes'),
  })
);

app.use(express.static(publicDir, { extensions: ['html'] }));

const server = app.listen(PORT, async () => {
  console.log(`Forza Radio (dev) on http://localhost:${PORT}`);
  try {
    const manifest = await buildManifest();
    if (!manifest.stations.length) {
      // No local audio (it lives in R2 on this machine) — don't clobber the
      // committed manifest.json: it IS the production schedule.
      const saved = JSON.parse(fs.readFileSync(path.join(publicDir, 'manifest.json'), 'utf8'));
      remoteTracks = new Set(saved.stations.flatMap(s => s.tracks.map(t => t.path)));
      console.warn('No local soundtracks found — streaming tracks from the saved manifest.');
    } else {
      fs.writeFileSync(path.join(publicDir, 'manifest.json'), JSON.stringify(manifest));
      const tracks = manifest.stations.reduce((n, s) => n + s.count, 0);
      console.log(`Ready: ${manifest.stations.length} stations, ${tracks} tracks. Wrote public/manifest.json`);
    }
  } catch (e) {
    console.error('Failed to build manifest:', e.message);
  }
});

server.on('error', (e) => {
  console.error('Server error:', e.message);
  process.exit(1);
});
