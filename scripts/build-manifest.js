// Generate public/manifest.json from the soundtrack folders.
// Run this whenever you add/remove tracks, then commit the updated manifest.json
// and deploy. Durations are cached in .cache/ so re-runs are fast.
import fs from 'node:fs';
import path from 'node:path';
import { buildManifest, DEFAULTS } from '../lib/scan.js';

const out = path.join(DEFAULTS.publicDir, 'manifest.json');
const manifest = await buildManifest();
fs.writeFileSync(out, JSON.stringify(manifest));
const tracks = manifest.stations.reduce((n, s) => n + s.count, 0);
console.log(`Wrote ${out} — ${manifest.stations.length} stations, ${tracks} tracks.`);
