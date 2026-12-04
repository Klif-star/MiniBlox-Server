// api/roblox.js
// Mencari profil Roblox dari username: id, nama, display name, dan foto profil (headshot).
// Hanya membaca data publik. Tidak memakai cookie atau API key.

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-access-code');
  if (req.method === 'OPTIONS') return res.status(204).end();

  // kode akses yang sama dengan endpoint lain
  const need = process.env.ACCESS_CODE;
  if (need && req.headers['x-access-code'] !== need) {
    return res.status(401).json({ error: 'Kode akses salah' });
  }

  const username = String((req.query && req.query.username) || '').trim();
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
    return res.status(400).json({ error: 'Username tidak valid' });
  }

  try {
    const r1 = await fetch('https://users.roblox.com/v1/usernames/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [username], excludeBannedUsers: true })
    });
    if (!r1.ok) return res.status(502).json({ error: 'Roblox menolak permintaan (' + r1.status + ')' });
    const j1 = await r1.json();
    const u = j1.data && j1.data[0];
    if (!u) return res.status(404).json({ error: 'Username tidak ditemukan' });

    // foto profil; kalau gagal, login tetap jalan tanpa foto
    let avatar = '';
    try {
      const r2 = await fetch('https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=' + u.id + '&size=150x150&format=Png&isCircular=false');
      if (r2.ok) {
        const j2 = await r2.json();
        const d = j2.data && j2.data[0];
        if (d && d.state === 'Completed') avatar = d.imageUrl || '';
      }
    } catch (e) {}

    return res.status(200).json({ id: u.id, name: u.name, displayName: u.displayName || u.name, avatar });
  } catch (e) {
    return res.status(500).json({ error: 'Gagal: ' + e.message });
  }
};
