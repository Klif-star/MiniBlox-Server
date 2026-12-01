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

// EKSPERIMENTAL: endpoint Roblox berbasis cookie .ROBLOSECURITY (tidak memakai API key).
// POST /api/world  body (teks JSON):
//  { cookie, action: "load" | "settings" | "image", universeId, ... }
//  settings: { placeId, name, description, access: "public" | "private" | "" }
//  image:    { kind: "icon" | "thumbnail", image: "data:image/jpeg;base64,..." }
// Cookie hanya dipakai untuk request ini. Tidak disimpan dan tidak dikembalikan.
module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'Gunakan POST' });

  let b;
  try { b = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { error: 'Isi permintaan tidak valid' }); }
  const ck = String((b && b.cookie) || '').trim().replace(/^\.ROBLOSECURITY=/, '').replace(/;+$/, '');
  if (!ck || ck.length > 4000 || !/^[\x21-\x7E]+$/.test(ck)) return send(res, 400, { error: 'Cookie tidak valid' });
  const u = String(b.universeId || '');
  if (!/^\d+$/.test(u)) return send(res, 400, { error: 'universeId harus angka' });
  const action = String(b.action || '');

  const call = async (url, method, payload, mkForm) => {
    const go = async csrf => {
      const h = { Accept: 'application/json', Cookie: '.ROBLOSECURITY=' + ck };
      if (csrf) h['x-csrf-token'] = csrf;
      let body;
      if (mkForm) body = mkForm();
      else if (payload !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(payload); }
      return fetch(url, { method, headers: h, body });
    };
    let r = await go('');
    const token = r.headers.get('x-csrf-token');
    if (r.status === 403 && token) r = await go(token);
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) {}
    return { ok: r.ok, status: r.status, data, text };
  };
  const detail = x => (x.data && (x.data.message || (x.data.errors && x.data.errors[0] && x.data.errors[0].message))) || x.text.slice(0, 160) || null;
  const pack = x => (x.ok ? { ok: true, status: x.status } : { ok: false, status: x.status, detail: detail(x) });

  try {
    const results = {};
    if (action === 'load') {
      const x = await call('https://develop.roblox.com/v1/universes/' + u, 'GET');
      results.load = Object.assign(pack(x), x.ok && x.data ? { name: x.data.name, description: x.data.description, isActive: x.data.isActive } : {});
    } else if (action === 'settings') {
      const name = String(b.name || '').trim().slice(0, 50);
      const hasDesc = b.description !== undefined && b.description !== null;
      const desc = hasDesc ? String(b.description).slice(0, 1000) : '';
      const fields = {};
      if (name) fields.name = name;
      if (hasDesc) fields.description = desc;
      if (Object.keys(fields).length) {
        results.config = pack(await call('https://develop.roblox.com/v2/universes/' + u + '/configuration', 'PATCH', fields));
        const p = String(b.placeId || '');
        if (/^\d+$/.test(p)) results.place = pack(await call('https://develop.roblox.com/v2/places/' + p, 'PATCH', fields));
      }
      if (b.access === 'public' || b.access === 'private') {
        const path = b.access === 'public' ? 'activate' : 'deactivate';
        results.access = pack(await call('https://develop.roblox.com/v1/universes/' + u + '/' + path, 'POST'));
      }
    } else if (action === 'image') {
      const kind = b.kind === 'icon' ? 'icon' : (b.kind === 'thumbnail' ? 'thumbnail' : '');
      const m = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image || ''));
      if (!kind || !m) return send(res, 400, { error: 'kind atau gambar tidak valid' });
      const buf = Buffer.from(m[2], 'base64');
      if (!buf.length || buf.length > 3300000) return send(res, 413, { error: 'Gambar terlalu besar' });
      const mime = m[1] === 'png' ? 'image/png' : 'image/jpeg';
      const url = 'https://publish.roblox.com/v1/games/' + u + (kind === 'icon' ? '/icon' : '/thumbnail/image');
      const mk = () => { const fd = new FormData(); fd.append('request.files', new Blob([buf], { type: mime }), kind + (mime === 'image/png' ? '.png' : '.jpg')); return fd; };
      results.image = pack(await call(url, 'POST', undefined, mk));
    } else {
      return send(res, 400, { error: 'action tidak dikenal' });
    }
    send(res, 200, { ok: true, results });
  } catch (e) {
    send(res, 502, { error: 'Tidak bisa menghubungi Roblox' });
  }
};
