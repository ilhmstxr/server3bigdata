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

// Pemetaan URL -> Controller di-handle oleh modul routes/api.js
app.register(apiRoutes);

const start = async () => {
    try {
        await assertConnection();
        const port = Number(process.env.PORT) || 3000;
        const host = process.env.HOST || '0.0.0.0';
        await app.listen({ port, host });
        app.log.info(`[NEXUS] Fastify API Gateway running on http://${host}:${port}`);

        // ---- Modul BMKG Ingestion & n8n Trigger -----------------------------
        // Aktifkan setelah server listen agar log poller terurut rapi.
        // Set BMKG_POLL_ENABLED=0 di .env untuk mematikan (dev/test).
        if (process.env.BMKG_POLL_ENABLED !== '0') {
            const bmkg = createBmkgIngestor(app);
            bmkg.start();
            // Clean shutdown: hentikan timer ketika Fastify ditutup.
            app.addHook('onClose', async () => bmkg.stop());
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