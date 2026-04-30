'use strict';

const mysql = require('mysql2/promise');

/**
 * createPool()
 * ------------------------------------------------------------------
 * Membangun kolam koneksi (Connection Pooling) ke MySQL.
 * - waitForConnections=true  : permintaan baru di-queue jika pool penuh.
 * - connectionLimit          : maksimal koneksi konstan (default 10),
 *                              mencegah server kehabisan memori TCP.
 * - queueLimit=0             : jumlah antrean tidak dibatasi (driver-level),
 *                              namun penolakan DDoS internal dilakukan
 *                              di layer Fastify (rate limit) bila perlu.
 *
 * Pool ini diekspor sebagai singleton agar seluruh controller berbagi
 * koneksi yang sama (Single Source of Truth).
 */
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'db_datacenter',
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  dateStrings: false,
});

/**
 * Health check ringan: memastikan kredensial valid pada saat bootstrap.
 */
async function assertConnection() {
  const conn = await pool.getConnection();
  try {
    await conn.ping();
  } finally {
    conn.release();
  }
}

module.exports = { pool, assertConnection };
