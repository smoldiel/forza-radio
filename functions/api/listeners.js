// «N слушают сейчас»: играющие клиенты пингуют POST каждые ~30с со случайным
// id сессии, счётчик = число живых пингов. Страну берём из request.cf.country
// и кладём в metadata ключа — тогда GET достаёт раскладку по странам из list()
// без отдельных чтений. Нужен KV-неймспейс RADIO_KV (см. DEPLOY.md); без него 501.
const PING_TTL = 120; // сек; минимум KV — 60

export async function onRequestPost({ request, env }) {
  if (!env.RADIO_KV) return new Response(null, { status: 501 });
  let id = '';
  try { id = String((await request.json()).id || ''); } catch { /* bad json */ }
  if (!/^[a-z0-9]{8,40}$/.test(id)) return new Response(null, { status: 400 });
  const country = (request.cf && request.cf.country) || 'XX';
  await env.RADIO_KV.put('p:' + id, '1', { expirationTtl: PING_TTL, metadata: { c: country } });
  return new Response(null, { status: 204 });
}

export async function onRequestGet({ env }) {
  if (!env.RADIO_KV) return new Response(null, { status: 501 });
  const counts = {};
  let cursor, total = 0;
  do {
    const page = await env.RADIO_KV.list({ prefix: 'p:', limit: 1000, cursor });
    total += page.keys.length;
    for (const k of page.keys) {
      const c = k.metadata?.c || 'XX';
      counts[c] = (counts[c] || 0) + 1;
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  const countries = Object.entries(counts)
    .filter(([c]) => c && c !== 'XX' && c !== 'T1') // прячем неизвестные / Tor
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([cc, n]) => ({ cc, n }));
  return Response.json({ n: total, countries }, { headers: { 'cache-control': 'no-store' } });
}
