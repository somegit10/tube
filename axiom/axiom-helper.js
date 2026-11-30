// AXIOM helper — a tiny Cloudflare Worker that fetches feeds and APIs which block direct browser requests
// (arXiv, YouTube channel feeds, podcast/blog RSS) and can hold your YouTube / Semantic Scholar keys server-side.
//
// Setup (Cloudflare dashboard → Workers & Pages → Create → Worker → "Hello World" → Deploy → Edit code):
//   1. Replace all code with this file and Deploy.
//   2. Settings → Variables and Secrets → add a Secret named TOKEN (generate it in AXIOM → Signal Lab → Helper).
//   3. Optional Secrets: YT_KEY (YouTube Data API key), S2_KEY (Semantic Scholar API key).
//   4. Paste the Worker URL (https://<name>.<you>.workers.dev) and the token into AXIOM → Signal Lab → Helper.
//
// Only requests carrying the correct token are served. GET works for any public http(s) URL;
// POST is allowed only to api.semanticscholar.org (batch lookups). Responses are capped at 5 MB.

const MAX_BYTES = 5_000_000;
const PRIVATE_HOST = /^(localhost|127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:)/i;

export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get('Origin') || '*';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'x-axiom-token, content-type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin'
    };
    const reply = (body, status = 200, extra = {}) => new Response(body, { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8', ...extra } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (!env.TOKEN) return reply('Helper is not configured: add a Secret named TOKEN in the Worker settings.', 500);
    if (req.headers.get('x-axiom-token') !== env.TOKEN) return reply('Forbidden: wrong or missing token.', 403);

    const u = new URL(req.url);
    if (u.pathname === '/health') {
      return reply(JSON.stringify({ ok: true, youtubeKey: !!env.YT_KEY, s2Key: !!env.S2_KEY, version: 1 }), 200, { 'Content-Type': 'application/json' });
    }

    let target;
    try { target = new URL(u.searchParams.get('url') || ''); } catch { return reply('Bad request: missing or invalid url parameter.', 400); }
    if (!/^https?:$/.test(target.protocol) || PRIVATE_HOST.test(target.hostname)) return reply('Bad request: only public http(s) URLs are allowed.', 400);
    if (req.method === 'POST' && target.hostname !== 'api.semanticscholar.org') return reply('POST is only allowed to api.semanticscholar.org.', 405);
    if (req.method !== 'GET' && req.method !== 'POST') return reply('Method not allowed.', 405);

    const headers = { 'User-Agent': 'AXIOM-helper/1.0 (personal research reader)', 'Accept': req.headers.get('Accept') || '*/*' };
    if (target.hostname === 'www.googleapis.com' && target.pathname.startsWith('/youtube/') && env.YT_KEY && !target.searchParams.get('key')) target.searchParams.set('key', env.YT_KEY);
    if (target.hostname === 'api.semanticscholar.org' && env.S2_KEY) headers['x-api-key'] = env.S2_KEY;

    const init = { method: req.method, headers, redirect: 'follow' };
    if (req.method === 'POST') { init.body = await req.text(); headers['Content-Type'] = 'application/json'; }

    let up;
    try { up = await fetch(target.toString(), init); } catch (e) { return reply('Upstream request failed: ' + (e && e.message || e), 502); }
    const declared = +(up.headers.get('content-length') || 0);
    if (declared > MAX_BYTES) return reply('Upstream response too large.', 413);
    const body = await up.arrayBuffer();
    if (body.byteLength > MAX_BYTES) return reply('Upstream response too large.', 413);
    return new Response(body, {
      status: up.status,
      headers: { ...cors, 'Content-Type': up.headers.get('Content-Type') || 'application/octet-stream', 'Cache-Control': 'no-store' }
    });
  }
};
