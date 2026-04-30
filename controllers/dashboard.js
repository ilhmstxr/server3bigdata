'use strict';

const { pool } = require('../config/database');
const { haversineKm, parseGempaCoords } = require('../services/bmkgIngestor');

/**
 * controllers/dashboard.js
 * ============================================================================
 * Read-only handlers untuk halaman dashboard React (CORE_MITIGATION_OS).
 * Semua endpoint bersifat GET, tidak menulis ke DB. Pool MySQL yang sama
 * dipakai bersama controller lain (Single Source of Truth).
 *
 * Endpoint:
 *   GET /api/dashboard/overview        ringkasan untuk header & 2 panel atas
 *   GET /api/dashboard/thermal-trend   data line chart (default 60 menit)
 *   GET /api/dashboard/audit           5 keputusan AI terakhir
 * ============================================================================
 */

const DC_LAT = Number(process.env.DATACENTER_LAT);
const DC_LON = Number(process.env.DATACENTER_LON);
const DC_NAME = process.env.DATACENTER_NAME || 'CORE_MITIGATION_DC';

function getDatacenterCoords() {
  if (Number.isFinite(DC_LAT) && Number.isFinite(DC_LON)) {
    return { lat: DC_LAT, lon: DC_LON };
  }
  return null;
}

/**
 * GET /api/dashboard/overview
 *   Mengagregasi: thermal terbaru, mitigation terbaru (status_bahaya),
 *   gempa BMKG terbaru, jarak haversine ke datacenter.
 */
function buildOverviewHandler(getIngestor) {
  return async function overview(request, reply) {
    try {
      // --- 1) Thermal terbaru ------------------------------------------------
      const [thermalRows] = await pool.execute(
        `SELECT created_at, temp_avg, temp_max, hum_avg, hum_max
         FROM thermal_logs
         ORDER BY created_at DESC
         LIMIT 1`
      );
      const thermal = thermalRows[0]
        ? {
            timestamp: thermalRows[0].created_at,
            temp_avg: Number(thermalRows[0].temp_avg),
            temp_max: Number(thermalRows[0].temp_max),
            hum_avg: Number(thermalRows[0].hum_avg),
            hum_max: Number(thermalRows[0].hum_max),
          }
        : null;

      // --- 2) Mitigation log terbaru (penentu Global Threat Indicator) -------
      const [mitRows] = await pool.execute(
        `SELECT created_at, magnitudo, jarak_km, suhu_referensi, status_bahaya, rekomendasi_ai
         FROM mitigation_logs
         ORDER BY created_at DESC
         LIMIT 1`
      );
      const mitigation = mitRows[0]
        ? {
            timestamp: mitRows[0].created_at,
            magnitudo: Number(mitRows[0].magnitudo),
            jarak_km: Number(mitRows[0].jarak_km),
            suhu_referensi: Number(mitRows[0].suhu_referensi),
            status_bahaya: mitRows[0].status_bahaya,
            rekomendasi_ai: mitRows[0].rekomendasi_ai,
          }
        : null;

      // --- 3) Gempa BMKG terbaru dari ingestor in-memory ---------------------
      const ingestor = getIngestor && getIngestor();
      const lastGempa = ingestor ? ingestor.getLastGempa() : null;
      const dc = getDatacenterCoords();
      const epi = parseGempaCoords(lastGempa);
      const distanceKm =
        dc && epi ? Number(haversineKm(dc.lat, dc.lon, epi.lat, epi.lon).toFixed(1)) : null;

      const seismic = lastGempa
        ? {
            tanggal: lastGempa.Tanggal,
            jam: lastGempa.Jam,
            datetime: lastGempa.DateTime || null,
            magnitudo: Number(lastGempa.Magnitude),
            kedalaman: lastGempa.Kedalaman,
            wilayah: lastGempa.Wilayah,
            potensi: lastGempa.Potensi,
            coordinates: epi,
            jarak_km: distanceKm,
            fetched_at: ingestor.getLastFetchedAt(),
          }
        : null;

      // --- 4) Status keamanan absolut: ikut mitigation_logs terbaru ---------
      const status = mitigation ? mitigation.status_bahaya : 'Aman';

      return reply.code(200).send({
        status: 'success',
        data: {
          server_time: new Date().toISOString(),
          datacenter: { name: DC_NAME, coords: dc },
          global_status: status, // 'Aman' | 'Waspada' | 'Kritis'
          thermal,
          mitigation,
          seismic,
        },
      });
    } catch (error) {
      request.log.error({ err: error }, 'dashboard.overview failed');
      return reply.code(500).send({ status: 'error', message: 'Overview query failure.' });
    }
  };
}

/**
 * GET /api/dashboard/thermal-trend?minutes=60
 *   Mengembalikan rata-rata suhu N menit terakhir untuk line chart.
 *   Data diurutkan menaik (oldest -> newest) agar siap dipakai Chart.js.
 */
async function thermalTrend(request, reply) {
  try {
    const minutesRaw = Number(request.query?.minutes);
    const minutes = Number.isFinite(minutesRaw) && minutesRaw > 0 && minutesRaw <= 24 * 60
      ? Math.floor(minutesRaw)
      : 60;

    const [rows] = await pool.execute(
      `SELECT created_at, temp_avg, temp_max, hum_avg
       FROM thermal_logs
       WHERE created_at >= (NOW(3) - INTERVAL ? MINUTE)
       ORDER BY created_at ASC`,
      [minutes]
    );

    return reply.code(200).send({
      status: 'success',
      data: {
        minutes,
        points: rows.map((r) => ({
          t: r.created_at,
          temp_avg: Number(r.temp_avg),
          temp_max: Number(r.temp_max),
          hum_avg: Number(r.hum_avg),
        })),
      },
    });
  } catch (error) {
    request.log.error({ err: error }, 'dashboard.thermalTrend failed');
    return reply.code(500).send({ status: 'error', message: 'Trend query failure.' });
  }
}

/**
 * GET /api/dashboard/audit?limit=5
 *   Mengembalikan N keputusan mitigasi terakhir untuk Audit Trail table.
 */
async function auditTrail(request, reply) {
  try {
    const limitRaw = Number(request.query?.limit);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 && limitRaw <= 100
      ? Math.floor(limitRaw)
      : 5;

    // mysql2 driver kadang bermasalah dengan ? pada LIMIT; aman karena
    // limit sudah di-coerce ke integer di atas.
    const [rows] = await pool.query(
      `SELECT id, created_at, magnitudo, jarak_km, suhu_referensi,
              status_bahaya, rekomendasi_ai
       FROM mitigation_logs
       ORDER BY created_at DESC
       LIMIT ${limit}`
    );

    return reply.code(200).send({
      status: 'success',
      data: rows.map((r) => ({
        id: r.id,
        timestamp: r.created_at,
        magnitudo: Number(r.magnitudo),
        jarak_km: Number(r.jarak_km),
        suhu_referensi: Number(r.suhu_referensi),
        status_bahaya: r.status_bahaya,
        rekomendasi_ai: r.rekomendasi_ai,
      })),
    });
  } catch (error) {
    request.log.error({ err: error }, 'dashboard.auditTrail failed');
    return reply.code(500).send({ status: 'error', message: 'Audit query failure.' });
  }
}

module.exports = {
  buildOverviewHandler,
  thermalTrend,
  auditTrail,
};
