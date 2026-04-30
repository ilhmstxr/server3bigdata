/**
 * api.js — wrapper kecil untuk endpoint dashboard Fastify.
 * URL relatif memanfaatkan proxy Vite (lihat vite.config.js).
 */

const BASE = import.meta.env.VITE_API_BASE || '';

async function getJson(path) {
  const res = await fetch(`${BASE}${path}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} — ${path} ${text.slice(0, 120)}`);
  }
  return res.json();
}

export const api = {
  overview: () => getJson('/api/dashboard/overview'),
  thermalTrend: (minutes = 60) => getJson(`/api/dashboard/thermal-trend?minutes=${minutes}`),
  audit: (limit = 5) => getJson(`/api/dashboard/audit?limit=${limit}`),
};
