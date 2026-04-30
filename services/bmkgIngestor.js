'use strict';

const axios = require('axios');

/**
 * services/bmkgIngestor.js
 * ============================================================================
 * "Penjaga Gerbang Seismik" — modul self-invoking polling yang:
 *   1. Menarik data autogempa BMKG setiap N detik (default 60s).
 *   2. Mendeduplikasi via state in-memory (Tanggal_Jam) untuk
 *      mencegah Spam Webhook ke n8n.
 *   3. Memicu webhook n8n hanya jika gempa baru terdeteksi.
 *
 * Sesuai spesifikasitambahan.md: TIDAK memakai cron lib, hanya
 * setTimeout/setInterval bawaan Node. State disimpan di RAM
 * (transient) — tidak menyentuh MySQL untuk hemat I/O.
 * ============================================================================
 */

const DEFAULTS = Object.freeze({
  BMKG_API_URL: 'https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json',
  BMKG_TIMEOUT_MS: 10000,
  BMKG_POLL_INTERVAL_MS: 60000,
  BMKG_POLL_INITIAL_DELAY_MS: 5000,
});

/**
 * Pabrikan poller. Menerima instance Fastify untuk logger,
 * mengembalikan handle { check, start, stop } agar lifecycle
 * terkontrol (mis. dipasang ke onClose hook saat graceful shutdown).
 */
function createBmkgIngestor(app, opts = {}) {
  const cfg = {
    bmkgUrl: opts.bmkgUrl || process.env.BMKG_API_URL || DEFAULTS.BMKG_API_URL,
    n8nUrl: opts.n8nUrl || process.env.N8N_GEMPA_WEBHOOK_URL || '',
    timeoutMs: Number(opts.timeoutMs || process.env.BMKG_TIMEOUT_MS) || DEFAULTS.BMKG_TIMEOUT_MS,
    intervalMs: Number(opts.intervalMs || process.env.BMKG_POLL_INTERVAL_MS) || DEFAULTS.BMKG_POLL_INTERVAL_MS,
    initialDelayMs: Number(opts.initialDelayMs || process.env.BMKG_POLL_INITIAL_DELAY_MS) || DEFAULTS.BMKG_POLL_INITIAL_DELAY_MS,
  };

  // State deduplikasi in-memory (transient, tidak ke DB).
  let lastQuakeId = '';
  // Cache objek gempa BMKG terbaru agar bisa dibaca oleh dashboard handler.
  let lastGempa = null;
  let lastFetchedAt = null;

  // Handle timer agar bisa dibersihkan saat shutdown.
  let initialTimer = null;
  let intervalTimer = null;
  let inFlight = false; // mencegah overlap jika BMKG lambat > intervalMs

  /**
   * Eksekusi satu siklus pengecekan BMKG.
   * Dibungkus try-catch agar kegagalan jaringan TIDAK mengcrash server.
   */
  async function check() {
    if (inFlight) {
      app.log.warn('[BMKG] Skip cycle: previous request masih berjalan.');
      return;
    }
    inFlight = true;
    try {
      const response = await axios.get(cfg.bmkgUrl, {
        timeout: cfg.timeoutMs,
        headers: { Accept: 'application/json' },
        // Sesuai spec: validasi struktur sebelum dipakai
        validateStatus: (s) => s >= 200 && s < 300,
      });

      const gempa = response.data && response.data.Infogempa && response.data.Infogempa.gempa;
      if (!gempa || !gempa.Tanggal || !gempa.Jam) {
        app.log.warn('[BMKG] Struktur respons tidak valid, abaikan siklus ini.');
        return;
      }

      // Selalu segarkan cache walau gempa-nya sama (untuk timestamp fetch).
      lastGempa = gempa;
      lastFetchedAt = new Date().toISOString();

      // 1) String identitas unik per gempa
      const currentQuakeId = `${gempa.Tanggal}_${gempa.Jam}`;

      // 2) Deduplikasi: data sama → diam.
      if (currentQuakeId === lastQuakeId) {
        return;
      }

      // First boot: jangan tembak webhook untuk gempa lama yang sudah
      // ada saat server menyala — cukup catat sebagai baseline.
      const isFirstSeen = lastQuakeId === '';
      lastQuakeId = currentQuakeId;

      if (isFirstSeen) {
        app.log.info(
          `[BMKG] Baseline ditetapkan (M ${gempa.Magnitude || '?'} @ ${gempa.Wilayah || '?'}). Tidak memicu webhook.`
        );
        return;
      }

      app.log.info(
        `[SEISMIC ALERT] Gempa BARU: M ${gempa.Magnitude} di ${gempa.Wilayah} (${gempa.Tanggal} ${gempa.Jam})`
      );

      // 3) Tembak webhook ke n8n — non-blocking, error tidak menjatuhkan loop.
      if (!cfg.n8nUrl) {
        app.log.warn('[BMKG] N8N_GEMPA_WEBHOOK_URL belum di-set, skip trigger.');
        return;
      }

      const payload = {
        event_type: 'new_earthquake',
        triggered_at: new Date().toISOString(),
        gempa_data: gempa,
      };

      axios
        .post(cfg.n8nUrl, payload, {
          timeout: cfg.timeoutMs,
          headers: { 'Content-Type': 'application/json' },
        })
        .then((res) => {
          app.log.info(`[N8N] Webhook terpicu (HTTP ${res.status}).`);
        })
        .catch((err) => {
          app.log.error(`[N8N ERROR] Gagal memicu webhook n8n: ${err.message}`);
        });
    } catch (error) {
      // Fail-safe: BMKG sering down/timeout. Jangan crash.
      app.log.error(`[BMKG ERROR] Gagal menarik data BMKG: ${error.message}`);
    } finally {
      inFlight = false;
    }
  }

  function start() {
    if (intervalTimer) return; // idempotent
    app.log.info(
      `[BMKG] Poller aktif: interval=${cfg.intervalMs}ms, timeout=${cfg.timeoutMs}ms, target=${cfg.bmkgUrl}`
    );
    initialTimer = setTimeout(check, cfg.initialDelayMs);
    intervalTimer = setInterval(check, cfg.intervalMs);
    // unref() agar timer tidak menahan Node tetap hidup saat shutdown.
    if (initialTimer.unref) initialTimer.unref();
    if (intervalTimer.unref) intervalTimer.unref();
  }

  function stop() {
    if (initialTimer) {
      clearTimeout(initialTimer);
      initialTimer = null;
    }
    if (intervalTimer) {
      clearInterval(intervalTimer);
      intervalTimer = null;
    }
    app.log.info('[BMKG] Poller dihentikan.');
  }

  return {
    check,
    start,
    stop,
    getLastQuakeId: () => lastQuakeId,
    getLastGempa: () => lastGempa,
    getLastFetchedAt: () => lastFetchedAt,
  };
}

/**
 * Haversine: hitung jarak (km) antara dua titik koordinat (lat/lon dalam derajat).
 * Dipakai dashboard untuk menghitung jarak episentrum gempa ke datacenter.
 */
function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371; // radius bumi (km)
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Parse koordinat gempa BMKG. Field "Coordinates" biasanya berupa "lat,lon"
 * tapi bisa juga "Lintang"/"Bujur" terpisah ("8.54 LS", "110.12 BT").
 */
function parseGempaCoords(gempa) {
  if (!gempa) return null;
  if (typeof gempa.Coordinates === 'string' && gempa.Coordinates.includes(',')) {
    const [latStr, lonStr] = gempa.Coordinates.split(',').map((s) => s.trim());
    const lat = Number(latStr);
    const lon = Number(lonStr);
    if (!Number.isNaN(lat) && !Number.isNaN(lon)) return { lat, lon };
  }
  // Fallback: parse "8.54 LS" / "110.12 BT".
  const parseAxis = (raw, posChar, negChar) => {
    if (typeof raw !== 'string') return NaN;
    const m = raw.match(/([\d.]+)/);
    if (!m) return NaN;
    const v = Number(m[1]);
    if (raw.toUpperCase().includes(negChar)) return -v;
    if (raw.toUpperCase().includes(posChar)) return v;
    return v;
  };
  const lat = parseAxis(gempa.Lintang, 'LU', 'LS');
  const lon = parseAxis(gempa.Bujur, 'BT', 'BB');
  if (Number.isNaN(lat) || Number.isNaN(lon)) return null;
  return { lat, lon };
}

module.exports = { createBmkgIngestor, haversineKm, parseGempaCoords };
