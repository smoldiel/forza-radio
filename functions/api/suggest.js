// Форма «предложи трек»: POST складывает предложение в KV (ключи s:<ts>).
// Прочитать накопленное: GET /api/suggest?token=<ADMIN_TOKEN> (env-переменная
// в настройках Pages). Без привязанного RADIO_KV отвечает 501 — клиент
// откатывается на mailto.
export async function onRequestPost({ request, env }) {
  if (!env.RADIO_KV) return new Response(null, { status: 501 });
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (await env.RADIO_KV.get('rl:' + ip)) return new Response(null, { status: 429 });
  let body = {};
  try { body = await request.json(); } catch { /* bad json */ }
  const text = String(body.text || '').trim().slice(0, 500);
  const contact = String(body.contact || '').trim().slice(0, 120);
  if (!text) return new Response(null, { status: 400 });
  const key = 's:' + Date.now() + ':' + Math.random().toString(36).slice(2, 8);
  await env.RADIO_KV.put(key, JSON.stringify({ text, contact, at: new Date().toISOString() }));
  await env.RADIO_KV.put('rl:' + ip, '1', { expirationTtl: 60 }); // 1 предложение/мин с IP
  return new Response(null, { status: 204 });
}

export async function onRequestGet({ request, env }) {
  if (!env.RADIO_KV) return new Response(null, { status: 501 });
  const token = new URL(request.url).searchParams.get('token');
  if (!env.ADMIN_TOKEN || token !== env.ADMIN_TOKEN) return new Response(null, { status: 403 });
  const list = await env.RADIO_KV.list({ prefix: 's:', limit: 1000 });
  const out = [];
  for (const k of list.keys.slice(-300)) {
    const v = await env.RADIO_KV.get(k.name);
    if (v) { try { out.push(JSON.parse(v)); } catch { /* skip */ } }
  }
  return Response.json(out.reverse(), { headers: { 'cache-control': 'no-store' } });
}
