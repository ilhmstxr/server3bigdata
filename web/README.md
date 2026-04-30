# CORE_MITIGATION_OS — Dashboard React

UI cyberpunk untuk peladen `datacenter-api` (Fastify) di `../`.

## Endpoint yang dikonsumsi

- `GET /api/dashboard/overview` — status global + thermal terbaru + gempa BMKG terbaru
- `GET /api/dashboard/thermal-trend?minutes=60` — line chart suhu 1 jam terakhir
- `GET /api/dashboard/audit?limit=5` — 5 keputusan AI terakhir

## Menjalankan (dev)

```bash
# 1. Jalankan backend Fastify dulu (port 3000)
cd ..
npm install
npm run dev

# 2. Di terminal lain, jalankan UI (port 5173)
cd web
npm install
npm run dev
```

Vite mem-proxy `/api/*` ke `http://localhost:3000` (lihat `vite.config.js`).
Untuk override, set `VITE_API_TARGET=http://host:port` sebelum `npm run dev`.

## Build produksi

```bash
npm run build
# hasil di ./dist — sajikan via Nginx / static hosting / Fastify static plugin
```

## Komponen utama

- `StatusBanner` — Global Threat Indicator (Aman/Waspada/Kritis -> hijau/kuning/merah)
- `ClimatePanel` — AVG/PEAK temp, humidity, "Updated Ns ago"
- `SeismicPanel` — magnitudo BMKG, jarak haversine, AI status badge
- `ThermalChart` — Chart.js line chart 1 jam terakhir
- `AuditTable` — 5 keputusan terakhir dari `mitigation_logs`

## Konfigurasi backend yang dibutuhkan

Tambahkan ke `.env` server Fastify:

```env
DATACENTER_NAME=CORE_MITIGATION_DC
DATACENTER_LAT=-6.2000
DATACENTER_LON=106.8166
CORS_ALLOW_ORIGIN=*
```
