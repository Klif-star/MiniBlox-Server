// Server MCP Kvrox (Streamable HTTP, tanpa paket tambahan). Simpan sebagai api/mcp.js
// Env Vercel: MCP_KODE, SUPABASE_URL, SUPABASE_SERVICE_KEY
const TABEL = 'kvrox_mcp';
const resepSchema = {
  type: 'object',
  properties: {
    mirror: { type: 'boolean', description: 'Cerminkan semua bentuk yang x-nya bukan 0' },
    detail: { type: 'integer', minimum: 16, maximum: 48 },
    bentuk: {
      type: 'array', minItems: 1, maxItems: 24,
      items: {
        type: 'object',
        properties: {
          p: { type: 'array', items: { type: 'number' }, description: 'posisi [x,y,z], y ke atas, depan +z' },
          r: { type: 'array', items: { type: 'number' }, description: 'jari-jari [x,y,z], lebih dari 0' },
          w: { type: 'string', description: 'warna #rrggbb' },
          halus: { type: 'number', description: 'lebar peleburan, 0.1 tegas, 0.35 lembut' }
        },
        required: ['p', 'r', 'w']
      }
    }
  },
  required: ['bentuk']
};
const TOOLS = [
  { name: 'buat_mesh', description: 'Buat atau ganti mesh di Kvrox dari gabungan halus bola/oval. Ukuran dalam stud.', inputSchema: resepSchema },
  { name: 'lihat_mesh', description: 'Lihat resep mesh terakhir sebelum mengubahnya.', inputSchema: { type: 'object', properties: {} } }
];

async function db(path, opt = {}) {
  const key = process.env.SUPABASE_SERVICE_KEY;
  const r = await fetch(process.env.SUPABASE_URL + '/rest/v1/' + path, {
    ...opt,
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...(opt.headers || {}) }
  });
  if (!r.ok) throw new Error('Database error ' + r.status);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
const baca = async () => ((await db(TABEL + '?id=eq.1&select=resep')) || [])[0]?.resep || null;
const angka3 = a => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);

async function panggil(name, args = {}) {
  if (name === 'lihat_mesh') return JSON.stringify(await baca());
  if (name !== 'buat_mesh') throw new Error('Perintah tidak dikenal');
  const B = args.bentuk;
  if (!Array.isArray(B) || !B.length || B.length > 24 || !B.every(b => b && angka3(b.p) && angka3(b.r) && b.r.every(v => v > 0 && v <= 50)))
    throw new Error('bentuk harus 1-24 item dengan p dan r berisi 3 angka');
  await db(TABEL, { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ id: 1, resep: args }) });
  return 'Tersimpan. Tekan "Ambil Mesh AI" di Kvrox.';
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, accept, mcp-protocol-version, mcp-session-id');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!process.env.MCP_KODE || req.query.kode !== process.env.MCP_KODE) return res.status(401).json({ error: 'Kode salah' });
  try {
    if (req.method === 'GET') {
      if (!req.query.ambil) return res.status(405).end();
      return res.status(200).json({ resep: await baca() });
    }
    if (req.method !== 'POST') return res.status(405).end();
    const m = req.body || {};
    if (m.id === undefined) return res.status(202).end();
    const ok = result => res.status(200).json({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'initialize')
      return ok({ protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'kvrox', version: '1.0.0' } });
    if (m.method === 'ping') return ok({});
    if (m.method === 'tools/list') return ok({ tools: TOOLS });
    if (m.method === 'tools/call') {
      try { return ok({ content: [{ type: 'text', text: await panggil(m.params?.name, m.params?.arguments) }] }); }
      catch (e) { return ok({ content: [{ type: 'text', text: e.message }], isError: true }); }
    }
    return res.status(200).json({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method tidak dikenal' } });
  } catch (e) { return res.status(500).json({ error: e.message }); }
};
