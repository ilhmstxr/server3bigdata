import React from 'react';
import { fmtNumber, relativeAgo } from '../utils.js';

/**
 * ClimatePanel — Internal Climate Telemetry (sistem pendingin).
 * AVG TEMP, PEAK TEMP, HUMIDITY + label "Updated Ns ago".
 */
export default function ClimatePanel({ thermal, mod = 'MOD-01-01' }) {
  const ago = thermal ? relativeAgo(thermal.timestamp) : '—';
  return (
    <section className="panel">
      <header className="panel-head">
        <span className="title">INTERNAL CLIMATE TELEMETRY</span>
        <span className="mod">{mod}</span>
      </header>
      <div className="panel-body">
        <div className="metric-row">
          <div className="metric avg">
            <div className="label">AVG TEMP</div>
            <div className="value">
              {fmtNumber(thermal?.temp_avg, 1)}
              <span className="unit">°C</span>
            </div>
          </div>
          <div className="metric peak">
            <div className="label">PEAK TEMP</div>
            <div className="value">
              {fmtNumber(thermal?.temp_max, 1)}
              <span className="unit">°C</span>
            </div>
          </div>
          <div className="metric hum">
            <div className="label">HUMIDITY</div>
            <div className="value">
              {fmtNumber(thermal?.hum_avg, 0)}
              <span className="unit">%</span>
            </div>
          </div>
        </div>
      </div>
      <footer className="panel-foot">
        <span />
        <span className="live">Updated {ago}</span>
      </footer>
    </section>
  );
}
