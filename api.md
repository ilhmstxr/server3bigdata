# API Reference — CORE_MITIGATION_OS (server3)

Dokumen ini merangkum seluruh endpoint HTTP yang diekspos oleh Fastify API
Gateway pada `server.js`. Sumber pemetaan URL: `routes/api.js`. Default base
URL pengembangan adalah `http://localhost:3000` (di produksi, Nginx mem-proxy
dari `:3003` lihat `sites-available.md`).

| # | Method | Path                          | Handler / Controller                          | Tujuan |
|---|--------|-------------------------------|-----------------------------------------------|--------|
| 1 | POST   | `/api/sensor/ingest`          | `controllers/sensorLog.js → ingestThermalData`| Menerima ringkasan thermal/humidity dari ESP32 |
| 2 | GET    | `/api/sensor/latest`          | `controllers/sensorLog.js → fetchLatestMetrics`| Mengembalikan metrik thermal terbaru (untuk n8n) |
| 3 | POST   | `/api/mitigasi/log`           | `controllers/mitigationLog.js → logAiMitigation`| Audit trail keputusan AI (Gemini via n8n) |
| 4 | GET    | `/api/dashboard/overview`     | `controllers/dashboard.js → buildOverviewHandler`| Ringkasan untuk header & 2 panel atas dashboard |
| 5 | GET    | `/api/dashboard/thermal-trend`| `controllers/dashboard.js → thermalTrend`     | Data line chart suhu/kelembapan N menit terakhir |
| 6 | GET    | `/api/dashboard/audit`        | `controllers/dashboard.js → auditTrail`       | N keputusan mitigasi terakhir (audit table) |
| 7 | OPTIONS| `/*` (wildcard)               | inline di `server.js`                         | CORS preflight, balas `204 No Content` |
| 8 | GET    | `/health`                     | inline di `routes/api.js`                     | Liveness probe |

> Semua endpoint dibungkus CORS via hook `onSend` di `server.js`
> (`Access-Control-Allow-Origin` = `process.env.CORS_ALLOW_ORIGIN` atau `*`).

---

## 1. `POST /api/sensor/ingest`

Ingestion ringkasan window dari ESP32 (payload ~1 KB, agregat per window).

**Request body** (JSON, semua field wajib):

```json
{
  "device_id": "ESP32-DC-01",
  "window_start": 1730457600,
  "window_end":   1730457660,
  "temperature": {
    "max": 31.4, "max_ts": 1730457612,
    "min": 28.9, "min_ts": 1730457633,
    "avg": 30.1
  },
  "humidity": {
    "max": 71.2, "max_ts": 1730457620,
    "min": 65.0, "min_ts": 1730457640,
    "avg": 68.3
  }
}
```

Validasi schema dilakukan oleh Fastify (lihat `routes/api.js:23-58`). Payload
tidak sesuai DTO akan ditolak otomatis dengan HTTP 400.

**Response 201**:

```json
{ "status": "success", "message": "Edge data recorded.", "insert_id": 123 }
```

**Error**: `400` (validasi field), `500` (`Database failure.`).

---

## 2. `GET /api/sensor/latest`

Mengambil baris terbaru dari `thermal_logs` (LIMIT 1, terindeks `created_at`).
Konsumen utama: workflow n8n.

**Response 200**:

```json
{
  "status": "success",
  "data": {
    "timestamp_sistem": "2025-11-01T08:00:00.000Z",
    "suhu":       { "rata_rata": 30.1, "puncak": 31.4 },
    "kelembapan": { "rata_rata": 68.3, "puncak": 71.2 }
  }
}
```

**Error**: `404` (`No edge data available.`), `500` (`Query failure.`).

---

## 3. `POST /api/mitigasi/log`

Mencatat keputusan Cloud LLM (Gemini) yang dipanggil n8n ke
`mitigation_logs` sebagai audit trail.

**Request body** (semua field wajib):

```json
{
  "magnitudo": 5.6,
  "jarak_km": 87.4,
  "suhu_referensi": 30.1,
  "status_bahaya": "Waspada",
  "rekomendasi_ai": "Aktifkan pendingin cadangan dan monitor selama 30 menit."
}
```

`status_bahaya` dibatasi enum: `"Aman" | "Waspada" | "Kritis"`.

**Response 201**:

```json
{ "status": "success", "message": "AI mitigation decision logged.", "insert_id": 456 }
```

**Error**: `400` (validasi/enum), `500` (`Audit trail failure.`).

---

## 4. `GET /api/dashboard/overview`

Mengagregasi data terbaru untuk dashboard React (header + 2 panel atas):
thermal terbaru, mitigation terbaru, gempa BMKG terbaru (in-memory dari
`services/bmkgIngestor`), serta jarak haversine ke datacenter.

Koordinat datacenter dibaca dari `process.env.DATACENTER_LAT` /
`DATACENTER_LON` (lihat `controllers/dashboard.js:20-29`).

**Response 200** (contoh):

```json
{
  "status": "success",
  "data": {
    "server_time": "2025-11-01T08:00:00.000Z",
    "datacenter": { "name": "CORE_MITIGATION_DC", "coords": { "lat": -7.95, "lon": 112.61 } },
    "global_status": "Waspada",
    "thermal":    { "timestamp": "...", "temp_avg": 30.1, "temp_max": 31.4, "hum_avg": 68.3, "hum_max": 71.2 },
    "mitigation": { "timestamp": "...", "magnitudo": 5.6, "jarak_km": 87.4, "suhu_referensi": 30.1, "status_bahaya": "Waspada", "rekomendasi_ai": "..." },
    "seismic": {
      "tanggal": "01 Nov 2025", "jam": "14:23:11 WIB",
      "datetime": "2025-11-01T07:23:11+00:00",
      "magnitudo": 5.6, "kedalaman": "10 km",
      "wilayah": "Pusat gempa berada di laut ...",
      "potensi": "Tidak berpotensi tsunami",
      "coordinates": { "lat": -8.12, "lon": 113.05 },
      "jarak_km": 87.4,
      "fetched_at": "2025-11-01T08:00:00.000Z"
    }
  }
}
```

`global_status` mengikuti `mitigation.status_bahaya` terbaru, default `"Aman"`
bila `mitigation_logs` masih kosong. Field bisa `null` bila belum ada data
(`thermal`, `mitigation`, `seismic`).

**Error**: `500` (`Overview query failure.`).

---

## 5. `GET /api/dashboard/thermal-trend`

Data line chart suhu/kelembapan untuk N menit terakhir.

**Query string**:

| Param     | Tipe    | Default | Batas        | Catatan |
|-----------|---------|---------|--------------|---------|
| `minutes` | integer | `60`    | `1..1440`    | Di luar batas / non-numerik akan di-fallback ke `60`. |

**Response 200**:

```json
{
  "status": "success",
  "data": {
    "minutes": 60,
    "points": [
      { "t": "2025-11-01T07:01:00.000Z", "temp_avg": 30.0, "temp_max": 30.9, "hum_avg": 68.1 },
      { "t": "2025-11-01T07:02:00.000Z", "temp_avg": 30.1, "temp_max": 31.0, "hum_avg": 68.2 }
    ]
  }
}
```

Urutan ascending (oldest → newest), siap pakai untuk Chart.js.

**Error**: `500` (`Trend query failure.`).

---

## 6. `GET /api/dashboard/audit`

N keputusan mitigasi terakhir untuk tabel Audit Trail.

**Query string**:

| Param   | Tipe    | Default | Batas      | Catatan |
|---------|---------|---------|------------|---------|
| `limit` | integer | `5`     | `1..100`   | Di luar batas / non-numerik akan di-fallback ke `5`. |

**Response 200**:

```json
{
  "status": "success",
  "data": [
    {
      "id": 456,
      "timestamp": "2025-11-01T08:00:00.000Z",
      "magnitudo": 5.6,
      "jarak_km": 87.4,
      "suhu_referensi": 30.1,
      "status_bahaya": "Waspada",
      "rekomendasi_ai": "Aktifkan pendingin cadangan ..."
    }
  ]
}
```

**Error**: `500` (`Audit query failure.`).

---

## 7. `OPTIONS /*` (CORS preflight)

Didefinisikan inline di `server.js:34`:

```js
app.options('/*', async (_req, reply) => reply.code(204).send());
```

Header CORS ditambahkan pada semua respons via hook `onSend`
(`server.js:28-33`).

---

## 8. `GET /health`

Liveness probe sederhana.

**Response 200**:

```json
{ "status": "ok", "service": "datacenter-api" }
```

---

## Catatan Operasional

- **Polling BMKG**: Bukan endpoint HTTP. `services/bmkgIngestor` melakukan
  polling ke `https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json` setiap
  `BMKG_POLL_INTERVAL_MS` (default 60000ms) dan menyimpan hasil terakhir di
  memori. State ini dibaca oleh `/api/dashboard/overview`.
- **Variabel env penting**: `PORT`, `HOST`, `LOG_LEVEL`, `CORS_ALLOW_ORIGIN`,
  `BMKG_POLL_ENABLED`, `BMKG_POLL_INTERVAL_MS`, `DATACENTER_LAT`,
  `DATACENTER_LON`, `DATACENTER_NAME` (lihat `.env.example`).
- **Body limit**: 32 KB (`server.js:20`). Cukup besar untuk payload IoT yang
  ~1 KB per window.
