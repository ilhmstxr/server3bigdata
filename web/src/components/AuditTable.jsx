import React from 'react';
import { fmtTimeLocal, statusClass, eventTypeFor, shortDecision } from '../utils.js';

/**
 * AuditTable — 5 keputusan mitigasi terakhir (mitigation_logs).
 * Kolom: TIMESTAMP | EVENT_TYPE | AI_DECISION (pill / teks).
 */
export default function AuditTable({ rows = [] }) {
  return (
    <section className="panel">
      <header className="panel-head">
        <span className="title">MITIGATION AUDIT TRAIL</span>
        <span className="mod">MOD-LG-03</span>
      </header>
      <div className="panel-body" style={{ padding: 0 }}>
        <table className="audit-table">
          <thead>
            <tr>
              <th style={{ width: 120 }}>TIMESTAMP</th>
              <th>EVENT TYPE</th>
              <th>AI DECISION</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={3}>
                  <div className="empty">// NO MITIGATION DECISIONS YET</div>
                </td>
              </tr>
            )}
            {rows.map((r) => {
              const cls = statusClass(r.status_bahaya);
              const decision = shortDecision(r.rekomendasi_ai);
              const isPill = cls === 'crit' || cls === 'warn';
              return (
                <tr key={r.id}>
                  <td>{fmtTimeLocal(r.timestamp)}</td>
                  <td className="cell-event">{eventTypeFor(r)}</td>
                  <td className="cell-decision">
                    {isPill ? <span className={`pill ${cls}`}>{decision}</span> : decision}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
