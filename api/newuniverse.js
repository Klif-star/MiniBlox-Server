const { send, guard } = require('../lib/common');

function readBody(req) {
  if (typeof req.body === 'string') return Promise.resolve(req.body);
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString('utf8'));
  return new Promise((ok, no) => {
    const c = [];
    req.on('data', d => c.push(d));
    req.on('end', () => ok(Buffer.concat(c).toString('utf8')));
    req.on('error', no);
  });
}

const TEMPLATE_PLACE_ID = 95206881; // template Baseplate

// EKSPERIMENTAL: memakai endpoint Roblox yang tidak resmi + cookie .ROBLOSECURITY.
// POST /api/newuniverse  body (teks JSON): { "cookie": "...", "name": "Nama", "universeId": "opsional" }
// Tanpa universeId: membuat experience baru. Dengan universeId: menambah place baru di experience itu.
// Cookie hanya dipakai untuk request ini. Tidak disimpan dan tidak dikembalikan.
module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'Gunakan POST' });

  let b;
  try { b = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { error: 'Isi permintaan tidak valid' }); }
  const ck = String((b && b.cookie) || '').trim().replace(/^\.ROBLOSECURITY=/, '').replace(/;+$/, '');
  if (!ck || ck.length > 4000 || !/^[\x21-\x7E]+$/.test(ck)) return send(res, 400, { error: 'Cookie tidak valid' });
  const name = String((b && b.name) || '').trim().slice(0, 50);
  const inU = String((b && b.universeId) || '').trim();
  if (inU && !/^\d+$/.test(inU)) return send(res, 400, { error: 'universeId harus angka' });

  const headers = csrf => Object.assign(
    { 'Content-Type': 'application/json', Accept: 'application/json', Cookie: '.ROBLOSECURITY=' + ck },
    csrf ? { 'x-csrf-token': csrf } : {}
  );
  const call = async (url, method, body) => {
    const opt = h => ({ method, headers: h, body: JSON.stringify(body) });
    let r = await fetch(url, opt(headers('')));
    const token = r.headers.get('x-csrf-token');
    if (r.status === 403 && token) r = await fetch(url, opt(headers(token)));
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) {}
    return { ok: r.ok, status: r.status, data, text };
  };

  try {
    if (inU) {
      const c = await call('https://apis.roblox.com/universes/v1/user/universes/' + inU + '/places', 'POST', { templatePlaceId: TEMPLATE_PLACE_ID });
      const pid = c.data && (c.data.placeId || c.data.id);
      if (!c.ok || !pid) {
        return send(res, 502, {
          error: 'Roblox menolak pembuatan place',
          robloxStatus: c.status,
          detail: (c.data && (c.data.message || (c.data.errors && c.data.errors[0] && c.data.errors[0].message))) || c.text.slice(0, 200) || null
        });
      }
      let renamed = null;
      if (name) {
        try { renamed = (await call('https://develop.roblox.com/v1/places/' + pid, 'PATCH', { name })).ok; }
        catch (e) { renamed = false; }
      }
      return send(res, 200, { ok: true, universeId: inU, placeId: pid, renamed });
    }
    const c = await call('https://apis.roblox.com/universes/v1/universes/create', 'POST', { templatePlaceId: TEMPLATE_PLACE_ID });
    const uid = c.data && (c.data.universeId || c.data.id);
    const pid = c.data && (c.data.rootPlaceId || c.data.placeId);
    if (!c.ok || !uid || !pid) {
      return send(res, 502, {
        error: 'Roblox menolak pembuatan experience',
        robloxStatus: c.status,
        detail: (c.data && (c.data.message || (c.data.errors && c.data.errors[0] && c.data.errors[0].message))) || c.text.slice(0, 200) || null
      });
    }
    let renamed = null;
    if (name) {
      try { renamed = (await call('https://develop.roblox.com/v2/universes/' + uid + '/configuration', 'PATCH', { name })).ok; }
      catch (e) { renamed = false; }
    }
    send(res, 200, { ok: true, universeId: uid, placeId: pid, renamed });
  } catch (e) {
    send(res, 502, { error: 'Tidak bisa menghubungi Roblox' });
  }
};
