// «N слушают сейчас»: играющие клиенты пингуют POST каждые ~30с со случайным
// id сессии, счётчик = число живых пингов. Нужен KV-неймспейс, привязанный к
// Pages-проекту под именем RADIO_KV (см. DEPLOY.md). Без него отвечает 501 —
// клиент просто прячет счётчик.
const PING_TTL = 120; // сек; минимум KV — 60

export async function onRequestPost({ request, env }) {
  if (!env.RADIO_KV) return new Response(null, { status: 501 });
  let id = '';
  try { id = String((await request.json()).id || ''); } catch { /* bad json */ }
  if (!/^[a-z0-9]{8,40}$/.test(id)) return new Response(null, { status: 400 });
  await env.RADIO_KV.put('p:' + id, '1', { expirationTtl: PING_TTL });
  return new Response(null, { status: 204 });
}

export async function onRequestGet({ env }) {
  if (!env.RADIO_KV) return new Response(null, { status: 501 });
  const list = await env.RADIO_KV.list({ prefix: 'p:', limit: 1000 });
  return Response.json({ n: list.keys.length }, { headers: { 'cache-control': 'no-store' } });
}
