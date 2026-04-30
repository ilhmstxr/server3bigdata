import React from 'react';

/**
 * Topbar — brand, navigasi statis, indikator ikon (cosmetic).
 */
export default function Topbar() {
  return (
    <div className="topbar">
      <div className="brand">CORE_MITIGATION_OS</div>
      <div className="topbar-nav">
        <span>SENSORS</span>
        <span>THREAT_MAP</span>
        <span>LOGISTICS</span>
        <span>SYSTEM_HEALTH</span>
      </div>
      <div className="topbar-icons">
        <span title="Settings">⚙</span>
        <span title="Alerts">⌁</span>
        <span title="Operator">◉</span>
      </div>
    </div>
  );
}
