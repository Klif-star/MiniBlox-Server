// Letakkan di proyek Vercel server: api/code.js
// Env var ACCESS_CODE harus SAMA dengan yang dipakai api/publish.js dkk untuk memeriksa header x-access-code.
// ALLOWED_ORIGINS (opsional): daftar origin dipisah koma, mis. "https://situskamu.com". Kosong = semua origin.
export default function handler(req, res) {
  const origin = req.headers.origin || '';
  const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (allowed.length && origin && !allowed.includes(origin)) return res.status(403).end('forbidden');
  res.setHeader('Access-Control-Allow-Origin', allowed.length && origin ? origin : '*');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).end('method not allowed');
  const code = process.env.ACCESS_CODE || '';
  if (!code) return res.status(500).end('ACCESS_CODE belum di-set');
  res.status(200).setHeader('Content-Type', 'text/plain; charset=utf-8').end(code);
}
