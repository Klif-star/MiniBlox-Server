// ===== ISI 3 NILAI DI BAWAH INI =====
// JANGAN dibagikan ke chat, dan JANGAN di-push ke GitHub publik.
// Kalau dikosongkan, kode otomatis memakai env var Vercel.
const CONFIG = {
  SUPABASE_URL: 'https://muqjvuzgycatdejbzxpx.supabase.co',
  SUPABASE_SERVICE_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im11cWp2dXpneWNhdGRlamJ6eHB4Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5NjgxNzM4MiwiZXhwIjoyMTEyMzkzMzgyfQ.neoggZzOg8hafzOD2_GmB3-c-SlzBRWA3PpRNMcKu94',
  HOME_SECRET: 'MiniBlox_Secret2027_X9pQ'
};
// ====================================
// Letakkan di proyek Vercel server: api/home.js  (satu file untuk semua aksi Home, hemat jumlah function)
// Env var: SUPABASE_URL, SUPABASE_SERVICE_KEY (service role, RAHASIA), HOME_SECRET (string acak panjang)
// GET  ?action=games | game&id=... | items
// POST ?action=login | me | claim | avatar | publish | deletegame | createitem | myitems | buy   (token dikirim di body)
const crypto = require('crypto');
const { send, guard, rbx } = require('../lib/common');

const SB = (CONFIG.SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
const KEY = CONFIG.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_KEY || "";
const SECRET = CONFIG.HOME_SECRET || process.env.HOME_SECRET || "";
const UUID = /^[0-9a-f-]{36}$/i;
const TYPES = ['hat', 'face', 'shirt', 'pants', 'accessory'];

async function sb(path, method, body, prefer) {
  const r = await fetch(SB + '/rest/v1/' + path, {
    method: method || 'GET',
    headers: Object.assign({ apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, prefer ? { Prefer: prefer } : {}),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const t = await r.text();
  let d = null; try { d = t ? JSON.parse(t) : null; } catch (e) {}
  return { ok: r.ok, status: r.status, data: d };
}
function sign(id) {
  const p = Buffer.from(JSON.stringify({ id: String(id), exp: Date.now() + 30 * 864e5 })).toString('base64url');
  return p + '.' + crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
}
function verify(tok) {
  const [p, s] = String(tok || '').split('.');
  if (!p || !s) return null;
  const e = crypto.createHmac('sha256', SECRET).update(p).digest('base64url');
  if (s.length !== e.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(e))) return null;
  try { const o = JSON.parse(Buffer.from(p, 'base64url').toString()); return o.exp > Date.now() && /^\d+$/.test(o.id) ? o.id : null; } catch (e) { return null; }
}
const out = (res, r, key, fail) => r.ok ? send(res, 200, { [key]: r.data }) : send(res, 502, { error: fail });

module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  if (!SB || !KEY || !SECRET) return send(res, 500, { error: 'SUPABASE_URL / SUPABASE_SERVICE_KEY / HOME_SECRET belum di-set' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const act = String(req.query.action || '');

  if (req.method === 'GET') {
    if (act === 'games') return out(res, await sb('games?select=id,owner_id,title,description,thumbnail,plays,updated_at&order=updated_at.desc&limit=50'), 'games', 'Gagal membaca game');
    if (act === 'game') {
      const id = String(req.query.id || '');
      if (!UUID.test(id)) return send(res, 400, { error: 'id tidak valid' });
      const r = await sb('games?id=eq.' + id + '&select=*');
      if (!r.ok) return send(res, 502, { error: 'Gagal membaca game' });
      return r.data && r.data[0] ? send(res, 200, { game: r.data[0] }) : send(res, 404, { error: 'Game tidak ditemukan' });
    }
    if (act === 'items') return out(res, await sb('items?select=*&order=created_at.desc&limit=100'), 'items', 'Gagal membaca item');
    return send(res, 400, { error: 'action tidak dikenal' });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Gunakan GET atau POST' });

  if (act === 'login') {
    let cookie = String(body.cookie || '').trim().replace(/^\.?ROBLOSECURITY=/i, '').replace(/;.*$/, '');
    if (cookie.length < 100 || /\s/.test(cookie)) return send(res, 400, { error: 'Cookie .ROBLOSECURITY tidak valid' });
    let me;
    try { me = await rbx('https://users.roblox.com/v1/users/authenticated', { headers: { Cookie: '.ROBLOSECURITY=' + cookie } }); }
    catch (e) { return send(res, 502, { error: 'Tidak bisa menghubungi Roblox' }); }
    if (me.status === 401 || me.status === 403) return send(res, 401, { error: 'Cookie ditolak Roblox' });
    if (!me.ok || !me.data || !me.data.id) return send(res, 502, { error: 'Roblox menolak permintaan' });
    const r = await sb('players?on_conflict=roblox_id', 'POST',
      { roblox_id: me.data.id, name: me.data.name, display_name: me.data.displayName || me.data.name },
      'resolution=merge-duplicates,return=representation');
    if (!r.ok || !r.data || !r.data[0]) return send(res, 502, { error: 'Gagal menyimpan pemain' });
    return send(res, 200, { token: sign(me.data.id), player: r.data[0] });
  }

  const id = verify(body.token);
  if (!id) return send(res, 401, { error: 'Sesi tidak valid, login ulang' });

  if (act === 'me') {
    const r = await sb('players?roblox_id=eq.' + id + '&select=*');
    return r.ok && r.data && r.data[0] ? send(res, 200, { player: r.data[0] }) : send(res, 404, { error: 'Pemain tidak ditemukan' });
  }
  if (act === 'claim') {
    const r = await sb('rpc/claim_weekly', 'POST', { p_id: Number(id) });
    return r.ok ? send(res, 200, r.data) : send(res, 502, { error: 'Gagal klaim Foz' });
  }
  if (act === 'avatar') {
    const a = body.avatar;
    if (!a || typeof a !== 'object' || Array.isArray(a) || JSON.stringify(a).length > 4000) return send(res, 400, { error: 'Data avatar tidak valid' });
    const r = await sb('players?roblox_id=eq.' + id, 'PATCH', { avatar: a });
    return r.ok ? send(res, 200, { ok: true }) : send(res, 502, { error: 'Gagal menyimpan avatar' });
  }
  if (act === 'publish') {
    const title = String(body.title || '').trim().slice(0, 60);
    const data = typeof body.data === 'string' ? body.data : '';
    if (!title || !data || data.length > 3500000) return send(res, 400, { error: 'Judul/data kosong atau terlalu besar (maks ~3,5 MB)' });
    const row = { title, description: String(body.description || '').slice(0, 300), data };
    if (typeof body.thumbnail === 'string' && body.thumbnail.length <= 200000) row.thumbnail = body.thumbnail;
    if (body.gameId) {
      const gid = String(body.gameId);
      if (!UUID.test(gid)) return send(res, 400, { error: 'gameId tidak valid' });
      row.updated_at = new Date().toISOString();
      const r = await sb('games?id=eq.' + gid + '&owner_id=eq.' + id, 'PATCH', row, 'return=representation');
      return r.ok && r.data && r.data[0] ? send(res, 200, { id: r.data[0].id }) : send(res, 403, { error: 'Bukan game milikmu atau tidak ada' });
    }
    row.owner_id = Number(id);
    const r = await sb('games', 'POST', row, 'return=representation');
    return r.ok && r.data && r.data[0] ? send(res, 200, { id: r.data[0].id }) : send(res, 502, { error: 'Gagal publish' });
  }
  if (act === 'deletegame') {
    const gid = String(body.gameId || '');
    if (!UUID.test(gid)) return send(res, 400, { error: 'gameId tidak valid' });
    const r = await sb('games?id=eq.' + gid + '&owner_id=eq.' + id, 'DELETE');
    return r.ok ? send(res, 200, { ok: true }) : send(res, 502, { error: 'Gagal menghapus' });
  }
  if (act === 'createitem') {
    const name = String(body.name || '').trim().slice(0, 40);
    const price = Number(body.price_foz || 0);
    const d = body.data;
    if (!name || !TYPES.includes(body.type) || !Number.isInteger(price) || price < 0 || price > 1000) return send(res, 400, { error: 'Nama/tipe/harga tidak valid' });
    if (!d || typeof d !== 'object' || Array.isArray(d) || JSON.stringify(d).length > 200000) return send(res, 400, { error: 'Data item tidak valid' });
    const r = await sb('items', 'POST', { creator_id: Number(id), name, type: body.type, price_foz: price, data: d }, 'return=representation');
    return r.ok && r.data && r.data[0] ? send(res, 200, { id: r.data[0].id }) : send(res, 502, { error: 'Gagal membuat item' });
  }
  if (act === 'myitems') return out(res, await sb('inventory?player_id=eq.' + id + '&select=item_id'), 'inventory', 'Gagal membaca inventory');
  if (act === 'buy') {
    const item = String(body.item || '');
    if (!UUID.test(item)) return send(res, 400, { error: 'item tidak valid' });
    const r = await sb('rpc/buy_item', 'POST', { p_id: Number(id), p_item: item });
    return r.ok ? send(res, 200, r.data) : send(res, 502, { error: 'Gagal membeli' });
  }
  return send(res, 400, { error: 'action tidak dikenal' });
};
