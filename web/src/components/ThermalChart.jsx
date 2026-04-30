import React, { useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Filler,
  Legend,
} from 'chart.js';
import { Line } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler, Legend);

/**
 * ThermalChart — line chart sederhana 1 jam terakhir.
 * Sumbu X = jam:menit, sumbu Y = °C. Step interpolation supaya
 * mirip ECG / industrial control chart.
 */
export default function ThermalChart({ points = [] }) {
  const { data, options } = useMemo(() => {
    const labels = points.map((p) => {
      const d = new Date(p.t);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    });

    const data = {
      labels,
      datasets: [
        {
          label: 'Avg °C',
          data: points.map((p) => p.temp_avg),
          borderColor: '#00e0ff',
          backgroundColor: 'rgba(0, 224, 255, 0.10)',
          borderWidth: 2,
          pointRadius: 0,
          tension: 0,
          stepped: 'middle',
          fill: true,
        },
      ],
    };

    const options = {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0a1620',
          borderColor: '#1f4d5b',
          borderWidth: 1,
          titleColor: '#9cb7c2',
          bodyColor: '#cfe9f0',
          displayColors: false,
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(0, 224, 255, 0.05)' },
          ticks: { color: '#557885', maxRotation: 0, autoSkipPadding: 24, font: { family: 'JetBrains Mono', size: 10 } },
        },
        y: {
          grid: { color: 'rgba(0, 224, 255, 0.06)', drawTicks: false },
          ticks: { color: '#557885', font: { family: 'JetBrains Mono', size: 10 }, callback: (v) => `${v}°` },
          suggestedMin: 18,
          suggestedMax: 30,
        },
      },
    };

    return { data, options };
  }, [points]);

  return (
    <section className="panel">
      <header className="panel-head">
        <span className="title">THERMAL TREND (1H)</span>
        <span className="mod">MOD-CH-08</span>
      </header>
      <div className="panel-body">
        <div className="chart-wrap">
          {points.length === 0 ? (
            <div className="empty">// AWAITING TELEMETRY...</div>
          ) : (
            <Line data={data} options={options} />
          )}
        </div>
      </div>
    </section>
  );
}
