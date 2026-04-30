import React from 'react';
import { fmtClock, statusClass, statusLabel } from '../utils.js';

/**
 * StatusBanner — Global Threat Indicator.
 * Warna ditentukan dari status_bahaya pada mitigation_logs terbaru:
 *   Aman (Hijau) | Waspada (Kuning) | Kritis (Merah).
 */
export default function StatusBanner({ status, now }) {
  const cls = statusClass(status) || 'ok';
  const label = statusLabel(status);
  return (
    <div className={`status-banner ${cls}`}>
      <div className="status-title">
        <span className="status-dot" />
        <span>SYSTEM STATUS: {label}</span>
      </div>
      <div className="status-time">SYS_TIME: {fmtClock(now)}</div>
    </div>
  );
}
