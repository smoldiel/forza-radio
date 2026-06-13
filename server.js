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
