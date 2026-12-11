const { send, guard, rbx } = require('../lib/common');

const TYPES = ['Model', 'Decal', 'MeshPart', 'Audio', 'Plugin', 'Video', 'FontFamily'];

// GET /api/toolbox?q=kata&type=Model&page=<nextPageToken>
// Versi ini mencoba GET (parameter query) dulu, lalu POST (body JSON) kalau ditolak, supaya cocok dengan versi API Roblox yang aktif.
module.exports = async (req, res) => {
  if (!guard(req, res)) return;
  if (req.method !== 'GET') return send(res, 405, { error: 'Gunakan GET' });
  const key = process.env.ROBLOX_API_KEY;
  if (!key) return send(res, 500, { error: 'ROBLOX_API_KEY belum diatur di Vercel' });

  const q = String(req.query.q || '').trim().slice(0, 100);
  const type = String(req.query.type || 'Model');
  const page = String(req.query.page || '');
  if (!TYPES.includes(type)) return send(res, 400, { error: 'type tidak valid', allowed: TYPES });

  const base = 'https://apis.roblox.com/toolbox-service/v2/assets:search';
  const qs = new URLSearchParams({ searchCategoryType: type, maxPageSize: '24', searchView: 'Full' });
  if (q) qs.set('query', q);
  if (page) qs.set('pageToken', page);
  const body = { searchCategoryType: type, maxPageSize: 24, searchView: 'Full' };
  if (q) body.query = q;
  if (page) body.pageToken = page;

  const tries = [], attempts = [
    () => rbx(base + '?' + qs.toString(), { method: 'GET', headers: { 'x-api-key': key } }),
    () => rbx(base, { method: 'POST', headers: { 'x-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  ];
  let r = null;
  for (let i = 0; i < attempts.length; i++) {
    try { r = await attempts[i](); } catch (e) { tries.push({ method: i ? 'POST' : 'GET', error: 'jaringan' }); r = null; continue; }
    tries.push({ method: i ? 'POST' : 'GET', status: r.status });
    if (r.ok) break;
    if (r.status === 401 || r.status === 429) break; // kunci salah / kena batas: percobaan lain tidak akan membantu
  }
  if (!r || !r.ok) {
    const st = r ? r.status : 0;
    const hint = st === 401 ? 'API key tidak valid' : st === 403 ? 'API key belum punya izin Creator Store / toolbox' : st === 429 ? 'Terlalu banyak permintaan, coba lagi nanti' : null;
    return send(res, st === 429 ? 429 : 502, {
      error: 'Roblox menolak permintaan',
      robloxStatus: st || null,
      hint,
      detail: (r && r.data && (r.data.message || r.data.title || r.data.detail || (r.data.errors && r.data.errors[0] && r.data.errors[0].message))) || hint,
      tried: tries
    });
  }

  const items = ((r.data && r.data.creatorStoreAssets) || []).map(x => {
    const a = x.asset || {}, m = a.model || {};
    const p = x.creatorStoreProduct && x.creatorStoreProduct.purchasePrice;
    const sig = p && p.quantity && p.quantity.significand;
    return {
      id: a.id, name: a.name, description: String(a.description || '').slice(0, 200),
      creator: (x.creator && x.creator.name) || '', verified: !!(x.creator && x.creator.verified), type,
      hasScripts: typeof m.hasScripts === 'boolean' ? m.hasScripts : null,
      scriptCount: typeof m.scriptCount === 'number' ? m.scriptCount : null,
      paid: !!(sig && Number(sig) > 0),
      upVotePercent: (x.voting && typeof x.voting.upVotePercent === 'number') ? x.voting.upVotePercent : null,
      thumbnail: null
    };
  }).filter(i => i.id);

  try {
    if (items.length) {
      const t = await rbx('https://thumbnails.roblox.com/v1/assets?assetIds=' + items.map(i => i.id).join(',') + '&returnPolicy=PlaceHolder&size=150x150&format=Png&isCircular=false');
      const map = {};
      ((t.data && t.data.data) || []).forEach(d => { if (d.imageUrl) map[d.targetId] = d.imageUrl; });
      items.forEach(i => { i.thumbnail = map[i.id] || null; });
    }
  } catch (e) {}

  send(res, 200, {
    items,
    nextPageToken: (r.data && r.data.nextPageToken) || null,
    total: (r.data && typeof r.data.totalResults === 'number') ? r.data.totalResults : null,
    suggestedQuery: (r.data && r.data.queryCorrection && r.data.queryCorrection.suggestedQuery) || null
  });
};
