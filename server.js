'use strict';

require('dotenv').config();

const Fastify = require('fastify');
const apiRoutes = require('./routes/api');
const { assertConnection } = require('./config/database');
const { createBmkgIngestor } = require('./services/bmkgIngestor');

/**
 * server.js — Entry point (Bootstrap Fastify)
 * ------------------------------------------------------------------
 * Tanggung jawab tunggal: meng-instansiasi Fastify, mendaftarkan
 * routes, dan menjalankan server. Tidak ada logika bisnis di sini.
 */
const app = Fastify({
    logger: {
        level: process.env.LOG_LEVEL || 'info',
    },
    bodyLimit: 32 * 1024, // payload IoT ~1 KB / window
    trustProxy: true,
});

// ---- CORS ringan (tanpa dependency tambahan) -------------------------------
// Memungkinkan React dev server (Vite, default :5173) memanggil API ini.
// Jika butuh kontrol lebih ketat di produksi, ganti dengan @fastify/cors.
const CORS_ALLOW_ORIGIN = process.env.CORS_ALLOW_ORIGIN || '*';
app.addHook('onSend', async (request, reply, payload) => {
    reply.header('Access-Control-Allow-Origin', CORS_ALLOW_ORIGIN);
    reply.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    return payload;
});
app.options('/*', async (_req, reply) => reply.code(204).send());

// ---- BMKG Ingestor (instansiasi awal, start setelah listen) ----------------
// Ingestor dibuat lebih dulu lalu di-decorate ke instance Fastify agar
// dashboard handler dapat membaca state in-memory (gempa terbaru) via
// `fastify.bmkgIngestor` saat routes diregister.
const bmkgIngestor =
    process.env.BMKG_POLL_ENABLED !== '0' ? createBmkgIngestor(app) : null;
app.decorate('bmkgIngestor', bmkgIngestor);

// Daftarkan onClose hook SEBELUM listen (Fastify melarang addHook setelah listen).
if (bmkgIngestor) {
    app.addHook('onClose', async () => bmkgIngestor.stop());
}

// Pemetaan URL -> Controller di-handle oleh modul routes/api.js
app.register(apiRoutes);

const start = async () => {
    try {
        await assertConnection();
        const port = Number(process.env.PORT) || 3000;
        const host = process.env.HOST || '0.0.0.0';
        await app.listen({ port, host });
        app.log.info(`[NEXUS] Fastify API Gateway running on http://${host}:${port}`);

        // ---- Aktifkan polling BMKG (setelah listen agar log rapi) -----------
        if (bmkgIngestor) {
            bmkgIngestor.start();
        } else {
            app.log.warn('[BMKG] Poller dimatikan (BMKG_POLL_ENABLED=0).');
        }
    } catch (err) {
        app.log.error(err);
        process.exit(1);
    }
};

// Graceful shutdown agar pool MySQL ditutup rapi.
const shutdown = async (signal) => {
    app.log.info(`Received ${signal}, shutting down...`);
    try {
        await app.close();
        process.exit(0);
    } catch (err) {
        app.log.error(err);
        process.exit(1);
    }
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start();