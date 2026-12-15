const { send, guard } = require('../lib/common');

// GET /api/asset?id=123   (opsional header: x-roblox-cookie = .ROBLOSECURITY)
// Mengunduh file aset (mis. Model Creator Store, format biner .rbxm) dan mengirimnya sebagai base64.
const MAX = 3300000; // ~4,4 MB setelah base64, di bawah batas respons Vercel
module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  if (req.method !== 'GET') return send(res, 405, { error: 'Gunakan GET' });
  const id = String(req.query.id || '');
  if (!/^\d{1,16}$/.test(id)) return send(res, 400, { error: 'id tidak valid' });
  const ck = String(req.headers['x-roblox-cookie'] || '').replace(/^\.?ROBLOSECURITY=/i, '').replace(/;.*$/, '').trim();
  const headers = { Accept: 'application/json', 'User-Agent': 'Roblox/WinInet' };
  if (ck) headers.Cookie = '.ROBLOSECURITY=' + ck;

  let meta, status = 0;
  try {
    const key = process.env.ROBLOX_API_KEY;
    let r = null;
    if (key) r = await fetch('https://apis.roblox.com/asset-delivery-api/v1/assetId/' + id, { headers: { 'x-api-key': key } });
    if (!r || (!r.ok && ck)) r = await fetch('https://assetdelivery.roblox.com/v2/assetId/' + id, { headers });
    status = r.status;
    meta = await r.json().catch(() => null);
  } catch (e) { return send(res, 502, { error: 'Tidak bisa menghubungi Roblox' }); }
  if (status === 401 || status === 403) return send(res, 403, { error: 'Roblox menolak akses aset', robloxStatus: status, detail: ck ? 'Aset ini tidak boleh diunduh dengan akunmu' : 'Tambahkan izin legacy-asset:manage pada API key, atau login cookie' });
  if (status < 200 || status >= 300 || !meta) return send(res, 502, { error: 'Roblox menolak permintaan', robloxStatus: status, detail: (meta && (meta.message || (meta.errors && meta.errors[0] && meta.errors[0].message))) || null });
  const loc = meta.location || (meta.locations && meta.locations[0] && meta.locations[0].location);
  if (!loc) return send(res, 502, { error: 'Aset tidak punya lokasi unduhan', robloxStatus: status, detail: JSON.stringify(meta).slice(0, 160) });

  let buf;
  try {
    const f = await fetch(loc);
    if (!f.ok) return send(res, 502, { error: 'Gagal mengunduh file aset', robloxStatus: f.status });
    buf = Buffer.from(await f.arrayBuffer());
  } catch (e) { return send(res, 502, { error: 'Gagal mengunduh file aset' }); }
  // Tanpa ?part= : perilaku lama (satu respons). Dengan ?part=N : file dipotong per MAX byte agar model besar tetap bisa diunduh.
  if (req.query.part === undefined) {
    if (buf.length > MAX) return send(res, 413, { error: 'File aset terlalu besar untuk Vercel (' + Math.round(buf.length / 1024) + ' KB)', parts: Math.ceil(buf.length / MAX), detail: 'Gunakan klien Kvrox terbaru (unduh per bagian)' });
    return send(res, 200, { id, size: buf.length, base64: buf.toString('base64') });
  }
  const part = parseInt(req.query.part, 10), parts = Math.max(1, Math.ceil(buf.length / MAX));
  if (!(part >= 0) || part >= parts) return send(res, 400, { error: 'part di luar rentang', parts });
  send(res, 200, { id, size: buf.length, part, parts, base64: buf.subarray(part * MAX, (part + 1) * MAX).toString('base64') });
};
