const { send, guard, rbx } = require('../lib/common');

// GET /api/avatar3d?userId=123  -> model avatar 3D asli (OBJ + MTL + tekstur) dari Roblox
// Roblox menyiapkan model ini secara asinkron: kalau state belum "Completed", balas 202 dan klien mengulang.
function cdnHost(hash) {
  let i = 31;
  for (let t = 0; t < 38 && t < hash.length; t++) i ^= hash.charCodeAt(t);
  return 't' + (i % 8) + '.rbxcdn.com';
}
async function getBuf(hash) {
  const urls = ['https://' + cdnHost(hash) + '/' + hash, 'https://t0.rbxcdn.com/' + hash];
  for (const u of urls) {
    try { const r = await fetch(u); if (r.ok) return Buffer.from(await r.arrayBuffer()); } catch (e) {}
  }
  return null;
}

module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  if (req.method !== 'GET') return send(res, 405, { error: 'Gunakan GET' });
  const userId = String(req.query.userId || '');
  if (!/^\d{1,15}$/.test(userId)) return send(res, 400, { error: 'userId tidak valid' });

  const key = process.env.ROBLOX_API_KEY;
  if (!key) return send(res, 500, { error: 'ROBLOX_API_KEY belum diatur di Vercel' });
  let t;
  try { t = await rbx('https://thumbnails.roblox.com/v1/users/avatar-3d?userId=' + userId, { headers: { 'x-api-key': key } }); }
  catch (e) { return send(res, 502, { error: 'Tidak bisa menghubungi Roblox' }); }
  const d = t.data && (Array.isArray(t.data.data) ? t.data.data[0] : t.data);
  if (t.status === 401 || t.status === 403) return send(res, 502, { error: 'API key butuh izin thumbnails (read)', robloxStatus: t.status });
  if (!t.ok || !d) return send(res, 502, { error: 'Roblox menolak permintaan', robloxStatus: t.status });
  if (d.state !== 'Completed' || !d.imageUrl) return send(res, 202, { state: d.state || 'Pending' });

  let meta;
  try { const r = await fetch(d.imageUrl); meta = await r.json(); }
  catch (e) { return send(res, 502, { error: 'Metadata avatar tidak bisa dibaca' }); }
  if (!meta || !meta.obj || !meta.mtl) return send(res, 502, { error: 'Metadata avatar tidak lengkap' });

  const [obj, mtl] = await Promise.all([getBuf(meta.obj), getBuf(meta.mtl)]);
  if (!obj || !mtl) return send(res, 502, { error: 'File model avatar tidak bisa diunduh' });

  const textures = {};
  let total = obj.length + mtl.length;
  for (const h of (meta.textures || [])) {
    const b = await getBuf(h);
    if (!b) continue;
    if (total + b.length * 1.4 > 4200000) break; // batas respons Vercel ~4,5 MB
    total += b.length * 1.4;
    textures[h] = 'data:image/png;base64,' + b.toString('base64');
  }
  send(res, 200, { state: 'Completed', userId, obj: obj.toString('utf8'), mtl: mtl.toString('utf8'), textures, aabb: meta.aabb || null });
};
