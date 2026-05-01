# Rangkuman Project `server3` — Datacenter API Gateway

## 1. Identitas Project

- **Nama paket:** `datacenter-api` (v1.0.0) — lihat `package.json`
- **Peran:** *Edge-IoT API Gateway* untuk sebuah datacenter mitigasi (`CORE_MITIGATION_OS`).
- **Fungsi inti:**
  1. Menerima data telemetri suhu/kelembapan dari ESP32.
  2. Menyajikan metrik termal terbaru ke orkestrator **n8n**.
  3. Mencatat *audit trail* keputusan AI (Gemini) yang dikirim balik dari n8n.
  4. Polling proaktif data gempa BMKG dan memicu webhook n8n bila ada gempa baru.
  5. Menyediakan endpoint *read-only* untuk dashboard React (`web/`).

---

## 2. Stack Teknologi

| Lapisan | Teknologi |
|---|---|
| Runtime | Node.js >= 18 (LTS), CommonJS |
| Web framework | **Fastify 4** (dipilih atas Express karena throughput JSON tinggi & latensi rendah) |
| Database | **MySQL/MariaDB** via `mysql2/promise` (Connection Pool, Prepared Statements) |
| HTTP client | `axios` (untuk poll BMKG & trigger webhook n8n) |
| Konfigurasi | `dotenv` (`.env`) |
| Frontend | React 18 + Vite 5 + Chart.js + react-chartjs-2 (folder `web/`) |
| Reverse proxy | Nginx (`sites-available.md`, `config.md`) |
| Process manager | `systemd` atau `pm2` (rekomendasi produksi) |

---

## 3. Struktur Direktori

```
server3/
├── server.js                 # Bootstrap Fastify (entry point)
├── schema.sql                # DDL MySQL (db_datacenter)
├── .env / .env.example       # Konfigurasi runtime
├── package.json
│
├── config/
│   └── database.js           # MySQL connection pool (singleton) + assertConnection()
│
├── controllers/
│   ├── sensorLog.js          # ingestThermalData(), fetchLatestMetrics()
│   ├── mitigationLog.js      # logAiMitigation()
│   └── dashboard.js          # overview, thermalTrend, auditTrail (read-only)
│
├── routes/
│   └── api.js                # Pemetaan URL -> handler + JSON Schema validator
│
├── services/
│   └── bmkgIngestor.js       # Poller BMKG + dedup state + trigger n8n + helper haversine
│
├── web/                      # Dashboard React (Vite)
│   ├── src/
│   │   ├── App.jsx           # Orkestrasi polling 3 endpoint dashboard
│   │   ├── api.js
│   │   └── components/       # Topbar, StatusBanner, ClimatePanel,
│   │                         # SeismicPanel, ThermalChart, AuditTable
│   ├── vite.config.js
│   └── package.json
│
├── config.md                 # Panduan Nginx khusus Fastify (port 3003 -> 3000)
├── sites-available.md        # Nginx satu-origin: SPA (dist) + /api/* proxy
├── spesifikasi.md            # PRD inti (Fastify, DTO, clean architecture)
└── spesifikasitambahan.md    # PRD modul BMKG ingestion + dedup
```

Pola yang dianut: **Controller–Route–Service** (Clean Architecture ringan, *Single Responsibility*).

---

## 4. Skema Database (`schema.sql`, DB `db_datacenter`)

### `thermal_logs` — agregasi window 60 detik dari ESP32
- Identitas: `id` BIGINT PK, `device_id` VARCHAR(64), `window_start`/`window_end` (Unix ts).
- Metrik suhu: `temp_max`, `temp_min`, `temp_avg` + timestamp puncak/lembah.
- Metrik kelembapan: `hum_max`, `hum_min`, `hum_avg` + timestamp puncak/lembah.
- `created_at` DATETIME(3) default `CURRENT_TIMESTAMP(3)`.
- **Index B-Tree** `idx_fast_fetch (created_at DESC)` dan `idx_device_time (device_id, created_at DESC)` → menjamin `SELECT ... ORDER BY created_at DESC LIMIT 1` ber-O(1).

### `mitigation_logs` — *audit trail* keputusan AI (Gemini via n8n)
- `magnitudo`, `jarak_km`, `suhu_referensi` (FLOAT).
- `status_bahaya` ENUM(`Aman`, `Waspada`, `Kritis`).
- `rekomendasi_ai` TEXT.
- Index `idx_mitigation_time` & `idx_status` untuk filter audit.

---

## 5. API Contract

| Method | Path | Fungsi | Sumber data |
|---|---|---|---|
| `POST` | `/api/sensor/ingest` | Insert satu window (60s) data sensor ke `thermal_logs` | ESP32 |
| `GET`  | `/api/sensor/latest` | Ambil 1 baris terbaru, diubah jadi JSON hierarkis | n8n |
| `POST` | `/api/mitigasi/log` | Insert keputusan AI ke `mitigation_logs` | n8n (post-Gemini) |
| `GET`  | `/api/dashboard/overview` | Agregasi: thermal terbaru + mitigation terbaru + gempa BMKG terbaru + jarak haversine | React UI |
| `GET`  | `/api/dashboard/thermal-trend?minutes=60` | Time-series suhu untuk line chart (max 24 jam) | React UI |
| `GET`  | `/api/dashboard/audit?limit=5` | N keputusan AI terakhir | React UI |
| `GET`  | `/health` | Health probe (dipakai Nginx/monitoring) | Monitoring |

**Validasi:** seluruh endpoint `POST` memakai **JSON Schema** Fastify (`routes/api.js`) sebagai *fail-safe* otomatis (HTTP 400 bila DTO tidak sesuai).

**Keamanan:** semua query memakai **Prepared Statements** (`?`) → anti SQL Injection.

---

## 6. Modul Inti

### 6.1 `server.js` (Bootstrap)
- Membuat instance Fastify dengan `bodyLimit: 32KB`, `trustProxy: true`, logger pino.
- Hook `onSend` menyuntikkan **CORS ringan** (tanpa `@fastify/cors`) — origin di-set dari `CORS_ALLOW_ORIGIN`.
- Menginstansiasi `bmkgIngestor` lalu `app.decorate('bmkgIngestor', ...)` agar handler dashboard bisa membaca state in-memory.
- `assertConnection()` memastikan kredensial DB valid sebelum `listen`.
- *Graceful shutdown* lewat `SIGINT`/`SIGTERM` → tutup pool MySQL & hentikan poller BMKG.

### 6.2 `config/database.js`
- `mysql2.createPool` dengan `connectionLimit=10`, `waitForConnections=true`, `enableKeepAlive=true`.
- Diekspor sebagai **singleton** (Single Source of Truth untuk semua controller).

### 6.3 `controllers/sensorLog.js`
- `ingestThermalData()` — destructuring & validasi `temperature`/`humidity`, lalu `INSERT INTO thermal_logs`.
- `fetchLatestMetrics()` — `SELECT ... LIMIT 1` ditopang index `created_at DESC`, output di-reshape jadi `{ suhu, kelembapan }`.

### 6.4 `controllers/mitigationLog.js`
- `logAiMitigation()` — pencatatan pasif dari n8n. Validasi enum `status_bahaya ∈ {Aman, Waspada, Kritis}`.

### 6.5 `controllers/dashboard.js`
- `buildOverviewHandler(getIngestor)` — gabungan: thermal terbaru + mitigation terbaru + gempa BMKG terbaru (dari memori ingestor) + jarak haversine ke koordinat datacenter (`DATACENTER_LAT/LON`).
- `thermalTrend()` — query rentang `INTERVAL ? MINUTE` (clamp 1..1440), data ASC siap pakai Chart.js.
- `auditTrail()` — N record terbaru `mitigation_logs` (limit 1..100, default 5).
- `global_status` mengikuti `mitigation_logs` terbaru (fallback `Aman`).

### 6.6 `services/bmkgIngestor.js` ("Penjaga Gerbang Seismik")
- Poll `https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json` setiap **60 detik** (`setInterval` murni, **tidak** memakai cron lib).
- *Initial delay* 5 detik agar log boot rapi.
- **Dedup state in-memory:** `lastQuakeId = "${Tanggal}_${Jam}"` → mencegah *spam webhook* ke n8n.
- *First-seen* setelah boot di-treat sebagai **baseline** (tidak memicu webhook untuk gempa lama).
- Trigger `POST` ke `N8N_GEMPA_WEBHOOK_URL` dengan payload `{ event_type, triggered_at, gempa_data }` — *non-blocking*, error tidak menjatuhkan loop.
- *Fail-safe:* `try/catch` membungkus seluruh siklus + `timeout` axios 10 detik (BMKG sering down).
- `inFlight` flag mencegah overlap bila respons BMKG lebih lambat dari `intervalMs`.
- `unref()` pada timer agar tidak menahan proses saat shutdown.
- Meng-ekspor juga `haversineKm()` dan `parseGempaCoords()` (parser `"lat,lon"` atau format `"8.54 LS"/"110.12 BT"`).

---

## 7. Konfigurasi Environment (`.env`)

| Variable | Default | Catatan |
|---|---|---|
| `PORT` | 3000 | Port Fastify (di belakang Nginx) |
| `HOST` | 127.0.0.1 | `0.0.0.0` hanya untuk dev lokal |
| `DB_HOST/PORT/USER/PASS/NAME` | `127.0.0.1` / `3306` / `root` / *(kosong)* / `db_datacenter` | Kredensial MySQL |
| `DB_CONNECTION_LIMIT` | 10 | Pool size |
| `BMKG_API_URL` | `…/autogempa.json` | Endpoint BMKG |
| `BMKG_TIMEOUT_MS` | 10000 | Timeout HTTP BMKG |
| `BMKG_POLL_INTERVAL_MS` | 60000 | 1 menit |
| `BMKG_POLL_INITIAL_DELAY_MS` | 5000 | Delay sebelum cek pertama |
| `BMKG_POLL_ENABLED` | 1 | Set `0` untuk mematikan poller (mis. dev) |
| `N8N_GEMPA_WEBHOOK_URL` | — | Webhook n8n untuk gempa baru |
| `CORS_ALLOW_ORIGIN` | `*` | Disarankan domain spesifik di produksi |
| `DATACENTER_NAME/LAT/LON` | `CORE_MITIGATION_DC / -6.2000 / 106.8166` | Dipakai untuk haversine |

---

## 8. Frontend `web/` — `CORE_MITIGATION_OS`

- React 18 SPA (Vite), build output di `web/dist`.
- **Polling cadence** (`App.jsx`):
  - `overview` & `audit` setiap 5 detik.
  - `thermal-trend` setiap 30 detik.
  - Live clock setiap 1 detik.
- Komponen UI:
  - `Topbar` — branding sistem.
  - `StatusBanner` — *Global Threat Indicator* (Aman/Waspada/Kritis → hijau/kuning/merah).
  - `ClimatePanel` — kartu AVG/PEAK suhu & kelembapan + "Updated Ns ago".
  - `SeismicPanel` — magnitudo BMKG, jarak haversine, badge status AI.
  - `ThermalChart` — line chart Chart.js (1 jam terakhir).
  - `AuditTable` — 5 keputusan AI terakhir.
- Vite mem-proxy `/api/*` ke `http://localhost:3000` (override lewat `VITE_API_TARGET`).

---

## 9. Topologi Deployment

### Mode A — Satu origin (rekomendasi, `sites-available.md`)
```
Browser ──► Nginx :3003 ──► [/]      static  /var/www/core-mitigation-os/dist
                          └► [/api/] proxy   127.0.0.1:3000 (Fastify)
                                                │
ESP32 ──HTTP──► Nginx :3003 ──/api/sensor/ingest─┤
n8n   ──HTTP──► Nginx :3003 ──/api/mitigasi/log──┤
                                                 └──► MySQL :3306
Fastify ──poll──► BMKG (autogempa.json)
Fastify ──webhook──► n8n :5678/webhook/gempa-baru
```
- SPA fallback `try_files $uri $uri/ /index.html`.
- Aset hashed `/assets/*` di-cache 1 tahun, `index.html` `no-store`.
- `gzip` aktif untuk text asset (~70% hemat bandwidth).

### Mode B — API-only (`config.md`)
- Nginx `:3003` hanya melayani `/api/` + `/health`, root → `404`.
- `limit_req_zone` 20 r/s burst 40 (rate-limit anti DDoS internal).
- Process manager: `systemd` (`datacenter-api.service`) atau `pm2`.

---

## 10. Pertimbangan Desain

- **Single Responsibility:** `server.js` hanya bootstrap, logika bisnis di controller, akses DB di `config/database.js`, polling di `services/`.
- **Performa:** B-Tree index pada `created_at` membuat *read terbaru* O(1). Pool MySQL keep-alive. Fastify body limit 32 KB sesuai payload IoT ~1 KB.
- **Keamanan:** Prepared Statements, JSON Schema validator, header keamanan via Nginx (`X-Content-Type-Options`, `X-Frame-Options`, dst.), `trustProxy=true` membaca `X-Forwarded-For` asli ESP32.
- **Resiliensi:** *fail-safe* di poller BMKG, dedup in-memory, *graceful shutdown* (`SIGINT/SIGTERM` → tutup pool & poller).
- **Observabilitas:** logger pino bawaan Fastify (`level=info` default), log Nginx terpisah per situs.
- **Dependensi minimal:** tanpa `cron`, tanpa `@fastify/cors` — CORS ringan via `onSend` hook.

---

## 11. Cara Menjalankan (dev)

```bash
# 1. Buat database & tabel
mysql -u root -p < schema.sql

# 2. Backend Fastify (port 3000)
npm install
cp .env.example .env   # lalu sesuaikan
npm run dev            # node --watch server.js

# 3. Frontend React (port 5173)
cd web
npm install
npm run dev
```

Health probe:

```bash
curl http://127.0.0.1:3000/health
# → {"status":"ok","service":"datacenter-api"}
```
