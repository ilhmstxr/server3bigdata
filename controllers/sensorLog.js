'use strict';

const { pool } = require('../config/database');

/**
 * Helper validasi: memastikan field numerik benar-benar ada (bukan undefined/null)
 * dan dapat dikonversi ke Number. Lemparkan error jika tidak valid.
 */
function requireNumber(value, fieldName) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) {
    const err = new Error(`Field "${fieldName}" wajib diisi dan harus numerik.`);
    err.statusCode = 400;
    throw err;
  }
  return Number(value);
}

function requireString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    const err = new Error(`Field "${fieldName}" wajib diisi (string).`);
    err.statusCode = 400;
    throw err;
  }
  return value.trim();
}

/**
 * ingestThermalData()
 * ------------------------------------------------------------------
 * Handler asinkronus yang mengekstraksi JSON dari ESP32, mem-validasi
 * eksistensi data, lalu mengeksekusi INSERT INTO thermal_logs dengan
 * Prepared Statements (mencegah SQL Injection).
 *
 * Endpoint: POST /api/sensor/ingest
 */
async function ingestThermalData(request, reply) {
  try {
    const body = request.body || {};
    const device_id = requireString(body.device_id, 'device_id');
    const window_start = requireNumber(body.window_start, 'window_start');
    const window_end = requireNumber(body.window_end, 'window_end');

    const t = body.temperature || {};
    const h = body.humidity || {};

    const temp_max = requireNumber(t.max, 'temperature.max');
    const temp_max_ts = requireNumber(t.max_ts, 'temperature.max_ts');
    const temp_min = requireNumber(t.min, 'temperature.min');
    const temp_min_ts = requireNumber(t.min_ts, 'temperature.min_ts');
    const temp_avg = requireNumber(t.avg, 'temperature.avg');

    const hum_max = requireNumber(h.max, 'humidity.max');
    const hum_max_ts = requireNumber(h.max_ts, 'humidity.max_ts');
    const hum_min = requireNumber(h.min, 'humidity.min');
    const hum_min_ts = requireNumber(h.min_ts, 'humidity.min_ts');
    const hum_avg = requireNumber(h.avg, 'humidity.avg');

    const query = `
      INSERT INTO thermal_logs
        (device_id, window_start, window_end,
         temp_max, temp_max_ts, temp_min, temp_min_ts, temp_avg,
         hum_max,  hum_max_ts,  hum_min,  hum_min_ts,  hum_avg)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const params = [
      device_id, window_start, window_end,
      temp_max, temp_max_ts, temp_min, temp_min_ts, temp_avg,
      hum_max,  hum_max_ts,  hum_min,  hum_min_ts,  hum_avg,
    ];

    const [result] = await pool.execute(query, params);

    return reply.code(201).send({
      status: 'success',
      message: 'Edge data recorded.',
      insert_id: result.insertId,
    });
  } catch (error) {
    request.log.error({ err: error }, 'ingestThermalData failed');
    const code = error.statusCode || 500;
    return reply.code(code).send({
      status: 'error',
      message: code === 500 ? 'Database failure.' : error.message,
    });
  }
}

/**
 * fetchLatestMetrics()
 * ------------------------------------------------------------------
 * Handler eksekusi cepat. Menjalankan SELECT dengan LIMIT 1 ditopang
 * B-Tree Index pada (created_at). Mentransformasi data datar menjadi
 * struktur JSON hierarkis untuk dikonsumsi oleh n8n.
 *
 * Endpoint: GET /api/sensor/latest
 */
async function fetchLatestMetrics(request, reply) {
  try {
    const query = `
      SELECT created_at, temp_avg, temp_max, hum_avg, hum_max
      FROM thermal_logs
      ORDER BY created_at DESC
      LIMIT 1
    `;
    const [rows] = await pool.execute(query);

    if (rows.length === 0) {
      return reply.code(404).send({
        status: 'error',
        message: 'No edge data available.',
      });
    }

    const row = rows[0];
    return reply.code(200).send({
      status: 'success',
      data: {
        timestamp_sistem: row.created_at,
        suhu: {
          rata_rata: Number(row.temp_avg),
          puncak: Number(row.temp_max),
        },
        kelembapan: {
          rata_rata: Number(row.hum_avg),
          puncak: Number(row.hum_max),
        },
      },
    });
  } catch (error) {
    request.log.error({ err: error }, 'fetchLatestMetrics failed');
    return reply.code(500).send({
      status: 'error',
      message: 'Query failure.',
    });
  }
}

module.exports = {
  ingestThermalData,
  fetchLatestMetrics,
};
