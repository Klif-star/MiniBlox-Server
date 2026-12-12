const { send, guard, rbx } = require('../lib/common');

// GET /api/avatar?username=nama -> rig, warna kulit, skala
module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  if (req.method !== 'GET') return send(res, 405, { error: 'Gunakan GET' });
  const username = String(req.query.username || '').trim();
  if (!/^\w{3,20}$/.test(username)) return send(res, 400, { error: 'username tidak valid' });
  try {
    const u = await rbx('https://users.roblox.com/v1/usernames/users', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [username] })
    });
    const user = u.data && u.data.data && u.data.data[0];
    if (!user) return send(res, 404, { error: 'User tidak ditemukan' });
    const a = await rbx('https://avatar.roblox.com/v2/avatar/users/' + user.id + '/avatar');
    if (!a.ok || !a.data) return send(res, 502, { error: 'Avatar tidak bisa diambil', robloxStatus: a.status });
    const c = a.data.bodyColor3s || {};
    const colors = {};
    ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'].forEach(k => {
      const v = c[k + 'Color3'];
      if (v) colors[k] = '#' + String(v).replace('#', '');
    });
    send(res, 200, { userId: user.id, username: user.name, displayName: user.displayName, rigType: a.data.playerAvatarType, scales: a.data.scales || {}, colors });
  } catch (e) { send(res, 502, { error: 'Tidak bisa menghubungi Roblox' }); }
};
