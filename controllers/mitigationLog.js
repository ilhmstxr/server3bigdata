'use strict';

const { pool } = require('../config/database');
const { sendWebhookJson } = require('../utils/webhookResponse');

const ALLOWED_STATUS = new Set(['Aman', 'Waspada', 'Kritis']);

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
 * logAiMitigation()
 * ------------------------------------------------------------------
 * Fungsi pencatatan pasif. Menerima data hasil penalaran Cloud LLM
 * (Gemini) dari webhook n8n dan mencatat keputusan tersebut ke tabel
 * mitigation_logs sebagai audit trail.
 *
 * Endpoint: POST /api/mitigasi/log
 */
async function logAiMitigation(request, reply) {
  try {
    const body = request.body || {};
    const magnitudo = requireNumber(body.magnitudo, 'magnitudo');
    const jarak_km = requireNumber(body.jarak_km, 'jarak_km');
    const suhu_referensi = requireNumber(body.suhu_referensi, 'suhu_referensi');
    const status_bahaya = requireString(body.status_bahaya, 'status_bahaya');
    const rekomendasi_ai = requireString(body.rekomendasi_ai, 'rekomendasi_ai');

    if (!ALLOWED_STATUS.has(status_bahaya)) {
      const err = new Error(
        `status_bahaya harus salah satu dari: ${[...ALLOWED_STATUS].join(' | ')}.`
      );
      err.statusCode = 400;
      throw err;
    }

    const query = `
      INSERT INTO mitigation_logs
        (magnitudo, jarak_km, suhu_referensi, status_bahaya, rekomendasi_ai)
      VALUES (?, ?, ?, ?, ?)
    `;
    const params = [magnitudo, jarak_km, suhu_referensi, status_bahaya, rekomendasi_ai];

    const [result] = await pool.execute(query, params);

    return sendWebhookJson(reply, {
      message: 'AI mitigation decision logged successfully',
      data: {
        insert_id: result.insertId,
        logged_at: new Date().toISOString()
      }
    }, 201);
  } catch (error) {
    request.log.error({ err: error }, 'logAiMitigation failed');
    const code = error.statusCode || 500;

    return sendWebhookJson(reply, {
      message: code === 500 ? 'Audit trail failure' : error.message
    }, code);
  }
}

module.exports = { logAiMitigation };
