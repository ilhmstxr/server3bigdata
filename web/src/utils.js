/**
 * utils.js — helpers tampilan (format waktu, status -> kelas CSS, dsb).
 */

export function fmtClock(date = new Date()) {
  // 14:02:44 UTC
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} UTC`;
}

export function fmtTimeLocal(iso) {
  if (!iso) return '--:--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function relativeAgo(iso) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ago`;
}

export function statusClass(status) {
  switch ((status || '').toLowerCase()) {
    case 'kritis':
      return 'crit';
    case 'waspada':
      return 'warn';
    case 'aman':
      return 'ok';
    default:
      return '';
  }
}

export function statusLabel(status) {
  switch ((status || '').toLowerCase()) {
    case 'kritis':
      return 'CRITICAL';
    case 'waspada':
      return 'WARNING';
    case 'aman':
      return 'OPTIMAL';
    default:
      return 'INITIALIZING';
  }
}

export function fmtNumber(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '--';
  return Number(value).toFixed(digits);
}

export function shortDecision(text) {
  if (!text) return 'NO_ACTION';
  // Ambil 1-3 kata pertama, upper case, replace whitespace -> _
  const t = String(text).trim().split(/\s+/).slice(0, 3).join('_').toUpperCase();
  return t.replace(/[^A-Z0-9_]/g, '').slice(0, 24) || 'NO_ACTION';
}

export function eventTypeFor(row) {
  if (!row) return 'SYSTEM';
  const s = (row.status_bahaya || '').toLowerCase();
  if (s === 'kritis') return 'SEISMIC_ANOMALY';
  if (s === 'waspada') return 'TEMP_SPIKE';
  if (Number(row.suhu_referensi) > 30) return 'TEMP_SPIKE';
  if (Number(row.magnitudo) > 0) return 'SEISMIC_ANOMALY';
  return 'ROUTINE_CHECK';
}
