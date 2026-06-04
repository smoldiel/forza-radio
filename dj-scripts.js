// Реплики ведущих. `npm run dj` превращает каждую строку в mp3 в
// forza-soundtracks/_dj/<Станция>/NN-<id>.mp3 через ElevenLabs TTS, а сканер
// вплетает их в расписание (пауза после каждых нескольких треков).
//
// Голос по умолчанию (если станции нет в STATION_VOICES ниже).
// Можно переопределить на всё разом переменной окружения ELEVENLABS_VOICE.
export const DEFAULT_VOICE = 'onwK4e9ZLuTAKqWW03F9'; // Daniel — Steady Broadcaster

// Голос на каждую станцию. ID — из доступных пресет-голосов ElevenLabs.
// Поменять: на сайте Voices → у голоса «...» → Copy Voice ID — и впиши сюда.
export const STATION_VOICES = {
  'Horizon Pulse':       'cjVigY5qzO86Huf0OWal', // Eric — smooth
  'Horizon Bass Arena':  'IKne3meq5aSn9XLyUdCD', // Charlie — deep, energetic
  'Horizon Wave':        'CwhRBWXzGAHq8TQ4Fs17', // Roger — laid-back
  'Horizon Mixtape':     'JBFqnCBsd6RMkjVDRZzb', // George — storyteller
  'Horizon Block Party': 'iP95p4xoKVk53GoZ742B', // Chris — down-to-earth
  'Horizon XS':          'SOYHLrjzK2X1ezoPC6cr', // Harry — fierce
  'Epitaph Records':     'N2lVS1w4EtoT3dr4eOWO', // Callum — husky
  'Hospital Records':    'TX3LPaxmHKxFdv7VOQHJ', // Liam — energetic
  'Gacha City Radio':    'cgSgspJ2msm6clMCkdW9', // Jessica — playful, bright
  'Radio Eterna':        'hpp4J3VqNfWAUOO0d1Us', // Bella — bright, warm
  'Sub Pop Records':     'bIHbv24MWmeRgasZH58o', // Will — relaxed
  'Horizon Opus':        'XrExE9yKIg1WjnnlVkGX', // Matilda — knowledgable
};

// Реплики намеренно «вне времени» (без дат/часов), чтобы работать в зацикленном эфире.
export const DJ_SCRIPTS = {
  'Horizon Pulse': [
    { id: 'intro', text: "Horizon Pulse — this is where the night finds its rhythm. Stay with me." },
    { id: 'keep-moving', text: "Keep moving, keep feeling. You're tuned to Horizon Pulse." },
  ],
  'Horizon Bass Arena': [
    { id: 'hands-up', text: "Hands up — you're in the Bass Arena. Let's go." },
    { id: 'floor', text: "If the floor's still standing, we're not done. Horizon Bass Arena." },
  ],
  'Horizon Wave': [
    { id: 'neon', text: "You're locked into Horizon Wave — neon lights, open road, no brakes. Stay with me." },
    { id: 'midnight', text: "This is the sound of midnight on the coast. Horizon Wave, keep cruising." },
    { id: 'synths', text: "Synths up, top down. You're on Horizon Wave." },
  ],
  'Horizon XS': [
    { id: 'turn-it-up', text: "Turn it up until something breaks. This is Horizon XS." },
    { id: 'no-mercy', text: "No ballads, no mercy. You're locked into Horizon XS." },
  ],
  'Horizon Block Party': [
    { id: 'pull-up', text: "Pull up — the Block Party never stops. You know the station." },
    { id: 'knocking', text: "Heads nodding, speakers knocking. Horizon Block Party." },
  ],
  'Hospital Records': [
    { id: 'dialed-in', text: "Drum and bass, dialed in. Welcome to Hospital Records." },
    { id: 'tempo', text: "Strap in — the tempo's about to climb. Hospital Records." },
  ],
  'Gacha City Radio': [
    { id: 'skyline', text: "Welcome to Gacha City — the brightest sound in the skyline." },
    { id: 'full-color', text: "Full color, full volume. You're tuned to Gacha City Radio." },
  ],
  'Sub Pop Records': [
    { id: 'good-company', text: "Sub Pop Records — guitars, fuzz, and good company." },
    { id: 'worth-it', text: "Loud, weird, and worth it. This is Sub Pop." },
  ],
  'Horizon Opus': [
    { id: 'breathe', text: "Breathe. You've reached Horizon Opus — the quiet between the noise." },
    { id: 'swell', text: "Let it swell. This is Horizon Opus." },
  ],
  'Horizon Mixtape': [
    { id: 'memory', text: "Horizon Mixtape — every track a different memory. Roll with it." },
    { id: 'no-rules', text: "No genre, no rules, all bangers. You're on Horizon Mixtape." },
  ],
  'Radio Eterna': [
    { id: 'bienvenido', text: "Bienvenido a Radio Eterna. El ritmo nunca para." },
    { id: 'sube', text: "Sube el volumen — esto es Radio Eterna." },
  ],
  'Epitaph Records': [
    { id: 'loud', text: "Epitaph Records — loud, fast, and proud. Crank it up." },
    { id: 'punk', text: "This is where punk lives. You're locked into Epitaph Records." },
  ],
};
