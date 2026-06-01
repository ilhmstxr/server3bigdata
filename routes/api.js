'use strict';

const {
  ingestThermalData,
  fetchLatestMetrics,
} = require('../controllers/sensorLog');
const { logAiMitigation } = require('../controllers/mitigationLog');
const {
  buildOverviewHandler,
  thermalTrend,
  auditTrail,
} = require('../controllers/dashboard');
const { createWebhookAuthMiddleware } = require('../middleware/webhookAuth');

/**
 * routes/api.js
 * ------------------------------------------------------------------
 * Pemetaan URL -> Controller. Skema JSON Schema dipakai sebagai
 * Fail-Safe: Fastify akan menolak request 400 secara otomatis bila
 * payload tidak sesuai kontrak DTO.
 */
async function apiRoutes(fastify, _opts) {
  // Create webhook auth middleware instance
  const webhookAuth = createWebhookAuthMiddleware({
    headerName: 'x-webhook-token',
    secretEnvVar: 'WEBHOOK_SECRET'
  });

  // A. Ingestion dari ESP32
  fastify.post('/api/sensor/ingest', {
    schema: {
      body: {
        type: 'object',
        required: ['device_id', 'window_start', 'window_end', 'temperature', 'humidity'],
        properties: {
          device_id: { type: 'string', minLength: 1 },
          window_start: { type: 'integer' },
          window_end: { type: 'integer' },
          temperature: {
            type: 'object',
            required: ['max', 'max_ts', 'min', 'min_ts', 'avg'],
            properties: {
              max: { type: 'number' },
              max_ts: { type: 'integer' },
              min: { type: 'number' },
              min_ts: { type: 'integer' },
              avg: { type: 'number' },
            },
          },
          humidity: {
            type: 'object',
            required: ['max', 'max_ts', 'min', 'min_ts', 'avg'],
            properties: {
              max: { type: 'number' },
              max_ts: { type: 'integer' },
              min: { type: 'number' },
              min_ts: { type: 'integer' },
              avg: { type: 'number' },
            },
          },
        },
      },
    },
    handler: ingestThermalData,
  });

  // B. Fetch latest untuk n8n
  fastify.get('/api/sensor/latest', fetchLatestMetrics);

  // C. Audit trail keputusan AI (PROTECTED - webhook auth required)
  fastify.post('/api/mitigasi/log', {
    preHandler: webhookAuth,
    schema: {
      body: {
        type: 'object',
        required: ['magnitudo', 'jarak_km', 'suhu_referensi', 'status_bahaya', 'rekomendasi_ai'],
        properties: {
          magnitudo: { type: 'number' },
          jarak_km: { type: 'number' },
          suhu_referensi: { type: 'number' },
          status_bahaya: { type: 'string', enum: ['Aman', 'Waspada', 'Kritis'] },
          rekomendasi_ai: { type: 'string', minLength: 1 },
        },
      },
    },
    handler: logAiMitigation,
  });

  // D. Dashboard read-only endpoints (dipakai oleh React UI).
  //    `getIngestor` di-decorate di server.js agar handler bisa membaca
  //    state in-memory BMKG terbaru (tanpa polling ulang ke BMKG).
  const getIngestor = () => fastify.bmkgIngestor || null;
  fastify.get('/api/dashboard/overview', buildOverviewHandler(getIngestor));
  fastify.get('/api/dashboard/thermal-trend', thermalTrend);
  fastify.get('/api/dashboard/audit', auditTrail);

  // Health probe
  fastify.get('/health', async () => ({ status: 'ok', service: 'datacenter-api' }));
}

module.exports = apiRoutes;
