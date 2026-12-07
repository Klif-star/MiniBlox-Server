const { send, guard, rbx } = require('../lib/common');

// POST /api/me   body: { "cookie": "<.ROBLOSECURITY>" }
// Cookie hanya dipakai untuk membaca akun yang sedang login. Tidak disimpan dan tidak dicatat di log.
module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'Gunakan POST' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  let cookie = String((body && body.cookie) || '').trim();
  cookie = cookie.replace(/^\.?ROBLOSECURITY=/i, '').replace(/;.*$/, '');
  if (cookie.length < 100 || /\s/.test(cookie)) return send(res, 400, { error: 'Cookie .ROBLOSECURITY tidak valid' });

  let me;
  try {
    me = await rbx('https://users.roblox.com/v1/users/authenticated', {
      headers: { Cookie: '.ROBLOSECURITY=' + cookie }
    });
  } catch (e) {
    return send(res, 502, { error: 'Tidak bisa menghubungi Roblox' });
  }
  if (me.status === 401 || me.status === 403) return send(res, 401, { error: 'Cookie ditolak Roblox (kedaluwarsa atau salah)' });
  if (!me.ok || !me.data || !me.data.id) return send(res, 502, { error: 'Roblox menolak permintaan', robloxStatus: me.status });

  let avatar = '';
  try {
    const t = await rbx('https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=' + me.data.id + '&size=150x150&format=Png&isCircular=false');
    const d = t.data && t.data.data && t.data.data[0];
    if (d && d.imageUrl) avatar = d.imageUrl;
  } catch (e) {}

  send(res, 200, { id: me.data.id, name: me.data.name, displayName: me.data.displayName || me.data.name, avatar });
};
