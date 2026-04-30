-- ============================================================================
-- DATACENTER-API · Skema Database (db_datacenter)
-- ============================================================================
-- Eksekusi sekali pada MySQL/MariaDB sebelum menjalankan server:
--   mysql -u root -p < schema.sql
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `db_datacenter`
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;

USE `db_datacenter`;

-- ----------------------------------------------------------------------------
-- thermal_logs : agregasi window 60 detik dari ESP32
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `thermal_logs` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `device_id`     VARCHAR(64)     NOT NULL,
  `window_start`  BIGINT UNSIGNED NOT NULL,
  `window_end`    BIGINT UNSIGNED NOT NULL,

  `temp_max`      FLOAT           NOT NULL,
  `temp_max_ts`   BIGINT UNSIGNED NOT NULL,
  `temp_min`      FLOAT           NOT NULL,
  `temp_min_ts`   BIGINT UNSIGNED NOT NULL,
  `temp_avg`      FLOAT           NOT NULL,

  `hum_max`       FLOAT           NOT NULL,
  `hum_max_ts`    BIGINT UNSIGNED NOT NULL,
  `hum_min`       FLOAT           NOT NULL,
  `hum_min_ts`    BIGINT UNSIGNED NOT NULL,
  `hum_avg`       FLOAT           NOT NULL,

  `created_at`    DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  KEY `idx_fast_fetch` (`created_at` DESC),
  KEY `idx_device_time` (`device_id`, `created_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- mitigation_logs : audit trail keputusan AI (Gemini) via n8n
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `mitigation_logs` (
  `id`              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `magnitudo`       FLOAT           NOT NULL,
  `jarak_km`        FLOAT           NOT NULL,
  `suhu_referensi`  FLOAT           NOT NULL,
  `status_bahaya`   ENUM('Aman','Waspada','Kritis') NOT NULL,
  `rekomendasi_ai`  TEXT            NOT NULL,
  `created_at`      DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  PRIMARY KEY (`id`),
  KEY `idx_mitigation_time` (`created_at` DESC),
  KEY `idx_status` (`status_bahaya`, `created_at` DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
