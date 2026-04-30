import React from 'react';
import { fmtNumber, statusClass } from '../utils.js';

/**
 * SeismicPanel — External Threat Radar.
 * SEISMIC_MAG, DISTANCE (km dari datacenter), AI_STATUS (badge).
 */
function aiStatusText(globalStatus, mitigation) {
  const s = (globalStatus || '').toLowerCase();
  if (s === 'kritis') return 'GRACEFUL_SHUTDOWN';
  if (s === 'waspada') return 'COOLING_BOOST';
  if (mitigation && mitigation.rekomendasi_ai) return 'MONITORING';
  return 'STANDBY';
}

export default function SeismicPanel({ seismic, mitigation, globalStatus, mod = 'MOD-TR-08' }) {
  const mag = seismic?.magnitudo;
  const dist = seismic?.jarak_km;
  const badgeCls = statusClass(globalStatus) || '';
  const aiText = aiStatusText(globalStatus, mitigation);

  return (
    <section className="panel">
      <header className="panel-head">
        <span className="title">EXTERNAL THREAT RADAR</span>
        <span className="mod">{mod}</span>
      </header>
      <div className="panel-body">
        <div className="metric-row">
          <div className="metric mag">
            <div className="label">SEISMIC MAG</div>
            <div className="value">
              {fmtNumber(mag, 1)}
              <span className="unit">Mw</span>
            </div>
          </div>
          <div className="metric dist">
            <div className="label">DISTANCE</div>
            <div className="value">
              {dist === null || dist === undefined ? '--' : fmtNumber(dist, 0)}
              <span className="unit">km</span>
            </div>
          </div>
          <div className="metric ai-status">
            <div className="label">AI STATUS</div>
            <div className="value" style={{ fontSize: '14px', paddingTop: 8 }}>
              <span className={`badge ${badgeCls}`}>{aiText}</span>
            </div>
          </div>
        </div>
      </div>
      <footer className="panel-foot">
        <span />
        <span>{seismic?.wilayah ? `EPI: ${seismic.wilayah}` : 'Scan Active'}</span>
      </footer>
    </section>
  );
}
