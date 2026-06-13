// Cloudflare Pages Function: переписывает OG-теги под станцию из ?station=...,
// чтобы расшаренная ссылка показывала имя/жанр/лого станции (краулеры
// мессенджеров и соцсетей не выполняют JS). Настройки не требует.
let manifestCache = null;

export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const page = await env.ASSETS.fetch(request);
  const id = url.searchParams.get('station');
  if (!id) return page;
  try {
    if (!manifestCache) {
      const r = await env.ASSETS.fetch(new URL('/manifest.json', url.origin));
      manifestCache = await r.json();
    }
    const s = (manifestCache.stations || []).find((x) => x.id === id);
    if (!s) return page;
    const title = `${s.name} — FORZA RADIO`;
    const desc = (s.tagline ? s.tagline + '. ' : '')
      + 'Synced Forza Horizon fan radio — everyone hears the same broadcast.';
    const img = new URL(s.logo || '/icon.svg', url.origin).href;
    const set = (attr) => ({ element(e) { e.setAttribute('content', attr); } });
    return new HTMLRewriter()
      .on('title', { element(e) { e.setInnerContent(title); } })
      .on('meta[name="description"]', set(desc))
      .on('meta[property="og:title"]', set(title))
      .on('meta[property="og:description"]', set(desc))
      .on('meta[property="og:image"]', set(img))
      .on('meta[property="og:url"]', set(`${url.origin}/?station=${encodeURIComponent(id)}`))
      .transform(page);
  } catch {
    return page;
  }
}
