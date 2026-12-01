const { send, guard, rbx } = require('../lib/common');

function readBody(req) {
  if (typeof req.body === 'string') return Promise.resolve(Buffer.from(req.body, 'utf8'));
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  return new Promise((ok, no) => {
    const c = [];
    req.on('data', d => c.push(d));
    req.on('end', () => ok(Buffer.concat(c)));
    req.on('error', no);
  });
}

// POST /api/publish?universeId=123&placeId=456&versionType=Saved|Published[&makePublic=1]
// makePublic=1: setelah upload berhasil, experience dijadikan PUBLIC lewat Open Cloud (butuh scope universe:write).
// Body: isi file .rbxlx (teks XML) atau .rbxl (biner)
module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'Gunakan POST' });
  const key = process.env.ROBLOX_API_KEY;
  if (!key) return send(res, 500, { error: 'ROBLOX_API_KEY belum diatur di Vercel' });

  const u = String(req.query.universeId || '');
  const p = String(req.query.placeId || '');
  const vt = String(req.query.versionType || 'Saved');
  if (!/^\d+$/.test(u) || !/^\d+$/.test(p)) return send(res, 400, { error: 'universeId dan placeId harus angka' });
  if (vt !== 'Saved' && vt !== 'Published') return send(res, 400, { error: 'versionType harus Saved atau Published' });

  let body;
  try { body = await readBody(req); } catch (e) { return send(res, 400, { error: 'Gagal membaca isi file' }); }
  if (!body || !body.length) return send(res, 400, { error: 'File kosong' });
  if (body.length > 4400000) return send(res, 413, { error: 'File terlalu besar (maks sekitar 4 MB di Vercel)' });
  const isBin = body.slice(0, 8).toString('latin1') === '<roblox!';
  const isXml = !isBin && body.slice(0, 400).toString('utf8').indexOf('<roblox') !== -1;
  if (!isBin && !isXml) return send(res, 400, { error: 'Isi bukan file .rbxlx atau .rbxl yang valid' });

  let r;
  try {
    r = await rbx('https://apis.roblox.com/universes/v1/' + u + '/places/' + p + '/versions?versionType=' + vt, {
      method: 'POST',
      headers: { 'x-api-key': key, 'Content-Type': isBin ? 'application/octet-stream' : 'application/xml' },
      body: body
    });
  } catch (e) {
    return send(res, 502, { error: 'Tidak bisa menghubungi Roblox' });
  }
  if (!r.ok) {
    return send(res, r.status === 429 ? 429 : 502, {
      error: 'Roblox menolak upload',
      robloxStatus: r.status,
      detail: (r.data && (r.data.message || r.data.title || r.data.detail)) || null
    });
  }
  const out = { ok: true, versionNumber: r.data && r.data.versionNumber != null ? r.data.versionNumber : null };
  if (String(req.query.makePublic || '') === '1') {
    try {
      const v = await rbx('https://apis.roblox.com/cloud/v2/universes/' + u + '?updateMask=visibility', {
        method: 'PATCH',
        headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: 'PUBLIC' })
      });
      out.public = v.ok;
      if (!v.ok) {
        out.publicStatus = v.status;
        out.publicDetail = (v.data && (v.data.message || v.data.title || v.data.detail)) || null;
      }
    } catch (e) {
      out.public = false;
      out.publicDetail = 'Tidak bisa menghubungi Roblox';
    }
  }
  send(res, 200, out);
};
