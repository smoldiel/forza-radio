# Деплой

Приложение разделено на две части, чтобы хоститься **бесплатно** и обновляться из GitHub:

- **Сайт** (крошечный: HTML/CSS/JS + `public/manifest.json`) → статический хостинг
  (Cloudflare Pages). Автодеплой на каждый `git push`.
- **Аудио** (сотни мегабайт mp3) → объектное хранилище (Cloudflare R2). **В git не кладём.**

Бэкенда в рантайме нет. Расписание — чистая функция от времени
(`(сейчас − EPOCH) mod длина_плейлиста`), а общие часы берутся из HTTP-заголовка
`Date`, который CDN и так отдаёт. Длительности заранее посчитаны в `manifest.json`,
который ты коммитишь.

Рекомендуемая связка: **Cloudflare Pages + Cloudflare R2** — у R2 10 ГБ бесплатно
и, главное, **бесплатный исходящий трафик** (сколько бы народу ни слушало — за
трафик не платишь). Альтернативы — в конце.

---

## 0. Один раз: подготовить репозиторий

```bash
npm install
npm run build      # сканирует forza-soundtracks/, пишет public/manifest.json
git init && git add . && git commit -m "Forza Radio"
# запушить в репозиторий на GitHub
```

Папка `forza-soundtracks/` намеренно в `.gitignore` — аудио едет в R2, а не в git.
А `public/manifest.json` коммитится (это и есть расписание).

---

## 1. Аудио → Cloudflare R2

1. Заводишь бесплатный аккаунт Cloudflare → **R2** → **Create bucket**, например
   `forza-radio-audio`.
2. **Заливаешь mp3, сохраняя структуру папок** (`Имя станции/Артист - Трек.mp3`).
   Имена объектов должны совпадать с путями в `manifest.json`.

   Для ~220 файлов проще всего [rclone](https://rclone.org/):
   - В R2 → **Manage R2 API Tokens** → создаёшь токен → запоминаешь *Access Key ID*,
     *Secret Access Key* и свой *account ID*.
   - `rclone config` → новый remote → тип `s3` → провайдер `Cloudflare` →
     вставляешь ключи → endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.
   - Заливка:
     ```bash
     rclone copy "F:\forza-online-radio\forza-soundtracks" r2:forza-radio-audio --transfers=16 --progress
     ```
   (Либо перетащить папки мышкой в дашборде R2.)

3. **Сделать доступным из веба** — один из вариантов:
   - Быстро: bucket → **Settings → Public access → R2.dev subdomain → Allow**.
     Получишь адрес вида `https://pub-XXXXXXXX.r2.dev`.
   - Лучше (для прода): **Custom domain** → `audio.твойдомен.com` (нужен домен на
     Cloudflare). Быстрее, кэшируется, без лимитов r2.dev.

4. **CORS** (нужен для аудио-визуализатора; без него не мешает). Bucket →
   **Settings → CORS policy**:
   ```json
   [
     { "AllowedOrigins": ["https://твойдомен.com", "https://*.pages.dev"],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["Range"],
       "MaxAgeSeconds": 86400 }
   ]
   ```

---

## 2. Указать сайту, где аудио

Правишь [`public/config.js`](public/config.js):

```js
window.RADIO_CONFIG = { audioBase: "https://pub-XXXXXXXX.r2.dev", audioCors: false };
// или: audioBase: "https://audio.твойдомен.com"
```

Коммит и пуш.

---

## 3. Сайт → Cloudflare Pages

1. Cloudflare → **Workers & Pages → Create → Pages → Connect to Git** → выбираешь репозиторий.
2. Настройки сборки:
   - **Framework preset:** None
   - **Build command:** *(оставить пустым)*
   - **Build output directory:** `public`
3. **Save and Deploy.** Получаешь `https://твой-проект.pages.dev`. Готово — сайт в эфире.

> Команда сборки пустая, потому что `manifest.json` уже закоммичен, а аудио лежит
> в R2. Pages просто раздаёт папку `public/`.

---

## 4. Свой домен

1. Добавляешь домен в Cloudflare (меняешь NS-серверы регистратора на Cloudflare),
   либо оставляешь у текущего регистратора и добавляешь CNAME.
2. Проект Pages → **Custom domains** → добавляешь `твойдомен.com` (и `www`).
3. (Если используешь сабдомен для аудио) R2 bucket → **Custom domain** →
   `audio.твойдомен.com`, и проверь, что `audioBase` в `config.js` совпадает.

Домен покупаешь где угодно (~$10/год). Всё остальное здесь — бесплатно.

---

## 5. Счётчик слушателей и форма «предложи трек» (Pages Functions + KV)

В репозитории есть папка `functions/` — Cloudflare Pages подхватывает её
автоматически при деплое (это бессерверные функции, бесплатный лимит — 100k
запросов/день):

- `functions/index.js` — OG-теги под станцию для ссылок вида `/?station=...`
  (превью в Telegram/Discord/соцсетях). **Работает сразу, настройки не нужны.**
- `functions/api/listeners.js` — счётчик «N listening now».
- `functions/api/suggest.js` — приём предложений треков.

Двум последним нужно хранилище (KV), один раз настраивается так:

1. Cloudflare → **Storage & Databases → KV** → **Create namespace**, имя
   например `forza-radio`.
2. Проект Pages → **Settings → Bindings** (или Functions) → **KV namespace
   bindings → Add**: variable name **`RADIO_KV`**, namespace — созданный выше.
3. Там же в **Environment variables** добавь **`ADMIN_TOKEN`** — любая длинная
   случайная строка. По ней читаешь накопленные предложения:
   `https://forzaradio.com/api/suggest?token=<ADMIN_TOKEN>` (JSON, новые сверху).
4. Передеплой (Deployments → Retry, либо просто следующий `git push`).

Без привязки KV сайт работает как раньше: счётчик не показывается, а форма
предложений откатывается на письмо в `ideas@forzaradio.com`.

> Почта на домене: Cloudflare → домен → **Email → Email Routing** → создать
> `ideas@forzaradio.com` → форвард на личный ящик. Бесплатно, личная почта
> нигде не светится.

---

## 6. Обновление музыки

1. Добавил/убрал файлы в `forza-soundtracks/` (имена — `Артист - Название.mp3`;
   новая папка = новая станция).
2. `npm run build` → пересобирает `public/manifest.json`.
3. `git commit -am "update tracks" && git push` → Pages редеплоит сам.
4. Заливаешь новые/изменённые файлы в R2 (снова `rclone copy ...` — он отправит только новое).

> Смена списка треков сдвигает расписание (это ожидаемо). Константа `EPOCH` в
> `lib/scan.js` держит всё детерминированным между пересборками — её не меняй.

---

## Ведущие (опционально)

У станций может быть AI-ведущий между треками. Реплики — в
[`dj-scripts.js`](dj-scripts.js); голос генерится через ElevenLabs:

```bash
$env:ELEVENLABS_API_KEY="sk_..."; npm run dj   # пишет forza-soundtracks/_dj/<Станция>/*.mp3
npm run build                                   # вплетает их в manifest.json
```

Потом заливаешь `forza-soundtracks/_dj/` в R2 вместе с музыкой. Пауза играет после
каждых нескольких треков (`DJ_EVERY` в `lib/scan.js`). Хочешь свой голос или другой
движок — просто положи mp3 в `forza-soundtracks/_dj/<Станция>/` и сделай
`npm run build`, сканер возьмёт что есть.

## Визуализатор и кросс-ориджин

Визуализатор читает живой звук. Аудио с того же домена (локалка) работает сразу.
Для аудио на R2/CDN добавь CORS-политику из шага 1.4 и поставь `audioCors: true` в
`public/config.js`. Без этого визуализатор переключится на синтетическую анимацию
(звук при этом играет нормально).

---

## Альтернативы

**Другие статические хостинги** (output-папка та же — `public/`): Netlify, Vercel,
GitHub Pages. Все подойдут; все отдают заголовок `Date` для синхронизации часов.

**Другие хранилища аудио:** Backblaze B2 (10 ГБ бесплатно) за Cloudflare для
бесплатного трафика; либо раздавать аудио с той же машины, если идёшь по пути VPS.

**Всё на одном дешёвом/бесплатном VPS (например, Oracle Cloud Always Free):**
запускаешь встроенный Node-сервер, он раздаёт и сайт, и аудио. Без разделения, без
коммита манифеста.
```bash
npm ci --omit=dev
pm2 start server.js --name forza-radio   # порт меняется переменной PORT
```
Reverse-proxy через Caddy для автоматического HTTPS:
```
radio.example.com {
    reverse_proxy localhost:8080
}
```
`public/config.js` оставь с `audioBase: ""` — тогда аудио раздаётся с того же домена из `/audio`.

---

## Сколько стоит

| Пункт | Цена |
|------|------|
| Cloudflare R2 (10 ГБ, трафик $0) | Бесплатно |
| Cloudflare Pages | Бесплатно |
| Домен | ~$10/год |

По факту — бесплатно в эксплуатации, независимо от числа слушателей.
