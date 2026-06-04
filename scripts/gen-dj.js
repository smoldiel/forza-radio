// Генерация клипов ведущих через ElevenLabs TTS.
//
//   ELEVENLABS_API_KEY=sk_... npm run dj
//
// Пишет forza-soundtracks/_dj/<Станция>/NN-<id>.mp3 (существующие файлы пропускает),
// дальше делаешь `npm run build` и заливаешь _dj/ в своё хранилище аудио. Хочешь
// другой движок (например, локальный Piper) — просто положи mp3 в эти папки сам,
// сканер возьмёт что есть.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DJ_SCRIPTS, DEFAULT_VOICE, STATION_VOICES } from '../dj-scripts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_ROOT = path.join(ROOT, 'forza-soundtracks', '_dj');
const API_KEY = process.env.ELEVENLABS_API_KEY;
const MODEL = process.env.ELEVENLABS_MODEL || 'eleven_multilingual_v2';

if (!API_KEY) {
  console.error('Задай ELEVENLABS_API_KEY (ключ — на elevenlabs.io). Опционально: ELEVENLABS_VOICE, ELEVENLABS_MODEL.');
  process.exit(1);
}

const slugLine = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

let made = 0, skipped = 0, failed = 0;
for (const [station, lines] of Object.entries(DJ_SCRIPTS)) {
  const voice = process.env.ELEVENLABS_VOICE || STATION_VOICES[station] || DEFAULT_VOICE;
  const dir = path.join(OUT_ROOT, station);
  await fsp.mkdir(dir, { recursive: true });
  let n = 0;
  for (const line of lines) {
    const num = String(++n).padStart(2, '0');
    const file = path.join(dir, `${num}-${line.id || slugLine(line.text)}.mp3`);
    if (fs.existsSync(file)) { skipped++; continue; }
    process.stdout.write(`TTS  ${station} #${num} ... `);
    try {
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}`, {
        method: 'POST',
        headers: { 'xi-api-key': API_KEY, 'content-type': 'application/json', accept: 'audio/mpeg' },
        body: JSON.stringify({
          text: line.text,
          model_id: MODEL,
          voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.3, use_speaker_boost: true },
        }),
      });
      if (!res.ok) { console.log(`FAIL ${res.status}: ${(await res.text()).slice(0, 160)}`); failed++; continue; }
      await fsp.writeFile(file, Buffer.from(await res.arrayBuffer()));
      console.log('ok');
      made++;
    } catch (e) { console.log('ERROR', e.message); failed++; }
  }
}

console.log(`\nГотово — создано ${made}, пропущено ${skipped}, ошибок ${failed}.`);
if (made > 0) console.log('Дальше: npm run build  (потом залей forza-soundtracks/_dj/ в хранилище аудио).');
