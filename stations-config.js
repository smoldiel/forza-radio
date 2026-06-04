// Оформление станций: фирменные цвета (неоновый градиент из двух цветов),
// подпись, частота (для тюнера), короткий глиф (запасной, если лого не загрузится)
// и путь к логотипу. Ключ — ТОЧНОЕ имя папки станции внутри forza-soundtracks/.
//
// logo:      картинку клади в public/logos/, путь указывай как '/logos/<файл>'.
// logoLight: true для ТЁМНЫХ логотипов (например, чёрный Opus) — тогда плитка
//            эмблемы станет светлой, чтобы лого было видно.
// Новой станции без записи здесь автоматически дадут цвет, частоту-заглушку и монограмму.
export const STATION_META = {
  'Horizon Pulse':       { tagline: 'DANCE · INDIE DANCE', color: '#4fe6d2', color2: '#57c8ff', glyph: 'PL', freq: 98.4,  logo: '/logos/FH6_RadioStations_HorizonPulse.webp' },
  'Horizon Bass Arena':  { tagline: 'HOUSE · BASS',        color: '#5ed840', color2: '#23b46a', glyph: 'BA', freq: 101.7, logo: '/logos/FH6_RadioStations_HorizonBassArena.webp' },
  'Horizon Wave':        { tagline: 'SYNTHWAVE · RETRO',   color: '#ff5cce', color2: '#57d6ff', glyph: 'WV', freq: 89.3,  logo: '/logos/FH6_RadioStations_HorizonWave.webp' },
  'Horizon Mixtape':     { tagline: 'THROWBACK · MIXED',   color: '#a64dff', color2: '#ff4dd0', glyph: 'MX', freq: 100.3, logo: '/logos/FH5_MixtapeRadio_Logo.webp' },
  'Horizon Block Party': { tagline: 'HIP-HOP · RAP',       color: '#ff3a72', color2: '#ff6a4d', glyph: 'BP', freq: 96.5,  logo: '/logos/FH6_RadioStations_HorizonBlockParty.webp' },
  'Horizon XS':          { tagline: 'ROCK · METAL',        color: '#e9ef3a', color2: '#f2c62a', glyph: 'XS', freq: 105.1, logo: '/logos/FH6_RadioStations_HorizonXS.webp' },
  'Epitaph Records':     { tagline: 'PUNK · ROCK',         color: '#ff3b46', color2: '#ff5e2a', glyph: 'EP', freq: 107.9, logo: '/logos/FH5_Radio_Epitaph.webp' },
  'Hospital Records':    { tagline: 'DRUM & BASS',         color: '#34c6ff', color2: '#2f63ff', glyph: '+',  freq: 92.9,  logo: '/logos/FH6_RadioStations_HospitalRecords.webp' },
  'Gacha City Radio':    { tagline: 'J-POP · ANIME',       color: '#ffd23b', color2: '#2f5cf0', glyph: 'GC', freq: 88.1,  logo: '/logos/FH6_RadioStations_GachaCityRadio.webp' },
  'Radio Eterna':        { tagline: 'LATIN · REGGAETON',   color: '#f3b079', color2: '#e07d54', glyph: 'ET', freq: 94.2,  logo: '/logos/FH5_EternaRadio_Logo.webp' },
  'Sub Pop Records':     { tagline: 'INDIE · ALT ROCK',    color: '#e6b24a', color2: '#c47a2c', glyph: 'SP', freq: 103.5, logo: '/logos/FH6_RadioStations_SubPopRecords.webp' },
  'Horizon Opus':        { tagline: 'CLASSICAL · SCORE',   color: '#b9a8ff', color2: '#7d8cff', glyph: 'OP', freq: 90.7,  logo: '/logos/FH6_RadioStations_HorizonOpus.webp', logoLight: true },
};

// Порядок переключения станций стрелками. Папки, которых тут нет,
// добавятся в конец по алфавиту.
export const STATION_ORDER = [
  'Horizon Pulse',
  'Horizon Bass Arena',
  'Horizon Wave',
  'Horizon Mixtape',
  'Horizon Block Party',
  'Horizon XS',
  'Epitaph Records',
  'Hospital Records',
  'Gacha City Radio',
  'Radio Eterna',
  'Sub Pop Records',
  'Horizon Opus',
];

function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const to = (x) => Math.round(255 * x).toString(16).padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

// Детерминированный двухцветный неон-градиент для станции без записи выше
// (цвет зависит от имени папки, поэтому стабилен между пересборками).
export function fallbackColors(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return { color: hslToHex(hue, 85, 62), color2: hslToHex((hue + 40) % 360, 82, 56) };
}
