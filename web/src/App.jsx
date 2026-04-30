import React, { useEffect, useRef, useState } from 'react';
import Topbar from './components/Topbar.jsx';
import StatusBanner from './components/StatusBanner.jsx';
import ClimatePanel from './components/ClimatePanel.jsx';
import SeismicPanel from './components/SeismicPanel.jsx';
import ThermalChart from './components/ThermalChart.jsx';
import AuditTable from './components/AuditTable.jsx';
import { api } from './api.js';

/**
 * App — orkestrasi data dashboard CORE_MITIGATION_OS.
 *
 * Strategi polling:
 *   - overview & audit  : tiap 5 detik (relatif murah)
 *   - thermal trend     : tiap 30 detik (data 1 jam, range besar)
 *   - SYS_TIME clock    : tiap 1 detik (update angka jam)
 */
const POLL_OVERVIEW_MS = 5000;
const POLL_TREND_MS = 30000;

export default function App() {
  const [overview, setOverview] = useState(null);
  const [trendPoints, setTrendPoints] = useState([]);
  const [audit, setAudit] = useState([]);
  const [now, setNow] = useState(new Date());
  const [error, setError] = useState(null);

  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  // Live clock
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Pull overview + audit
  useEffect(() => {
    let alive = true;
    async function tick() {
      try {
        const [ov, au] = await Promise.all([api.overview(), api.audit(5)]);
        if (!alive) return;
        setOverview(ov?.data || null);
        setAudit(au?.data || []);
        setError(null);
      } catch (err) {
        if (!alive) return;
        setError(err.message || 'Failed to fetch dashboard data.');
      }
    }
    tick();
    const id = setInterval(tick, POLL_OVERVIEW_MS);
    return () => { alive = false; clearInterval(id); };
  }, []);

  // Pull thermal trend
  useEffect(() => {
    let alive = true;
    async function tick() {
      try {
        const r = await api.thermalTrend(60);
        if (!alive) return;
        setTrendPoints(r?.data?.points || []);
      } catch {
        /* error sudah di-tangkap loop overview, abaikan agar UI tidak flicker */
      }
    }
    tick();
    const id = setInterval(tick, POLL_TREND_MS);
    return () => { alive = false; clearInterval(id); };
  }, []);

  const status = overview?.global_status || 'Aman';

  return (
    <div className="app">
      <Topbar />

      {error && <div className="error-banner">// LINK ERROR: {error}</div>}

      <StatusBanner status={status} now={now} />

      <div className="grid row-2" style={{ marginBottom: 14 }}>
        <ClimatePanel thermal={overview?.thermal} />
        <SeismicPanel
          seismic={overview?.seismic}
          mitigation={overview?.mitigation}
          globalStatus={status}
        />
      </div>

      <div className="grid row-trend">
        <ThermalChart points={trendPoints} />
        <AuditTable rows={audit} />
      </div>
    </div>
  );
}
