// Local development server. It regenerates public/manifest.json from the
// soundtrack folders, serves the static frontend, and serves the audio from
// /audio with byte-range support — so `npm start` mirrors production exactly,
// except production reads a committed manifest.json and streams audio from a CDN.
import express from 'express';
import fs from 'node:fs';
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
const pings = new Map(); // listener id -> expiry ms
const suggestions = [];
app.post('/api/listeners', (req, res) => {
  const id = String((req.body && req.body.id) || '');
  if (!/^[a-z0-9]{8,40}$/.test(id)) return res.status(400).end();
  pings.set(id, Date.now() + 120000);
  res.status(204).end();
});
app.get('/api/listeners', (req, res) => {
  const now = Date.now();
  for (const [id, exp] of pings) if (exp < now) pings.delete(id);
  res.set('cache-control', 'no-store').json({ n: pings.size });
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
      console.warn('No local soundtracks found — keeping existing public/manifest.json.');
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
