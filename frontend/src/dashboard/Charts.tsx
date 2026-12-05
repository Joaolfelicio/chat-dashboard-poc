import { useLayoutEffect, useRef } from 'react';
import type { Bucket, DashboardResult, TrendMode } from '../api/contracts';

function WeeklyTrend({ buckets, mode }: { buckets: Bucket[]; mode: TrendMode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const draw = () => {
      const bounds = element.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const ratio = Math.min(window.devicePixelRatio, 2);
      const width = bounds.width;
      const height = bounds.height;
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      const ctx = element.getContext('2d');
      if (!ctx) return;
      ctx.scale(ratio, ratio);
      const top = 8;
      const baseline = height - 6;
      const max = Math.max(1, ...buckets.map(({ count }) => count));
      const slot = width / buckets.length;
      const points = buckets.map(({ count }, index) => ({
        x: slot * (index + 0.5), y: baseline - count / max * (baseline - top),
      }));
      ctx.strokeStyle = '#dce6e5';
      for (const y of [top, (top + baseline) / 2, baseline]) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#15736b';
      if (mode === 'bar') {
        for (const { x, y } of points) {
          const barWidth = Math.min(26, slot * 0.6);
          ctx.fillRect(x - barWidth / 2, y, barWidth, baseline - y);
        }
        return;
      }
      if (points.length === 1) {
        ctx.beginPath();
        ctx.arc(points[0].x, points[0].y, 4, 0, 2 * Math.PI);
        ctx.fill();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(points[0].x, baseline);
      for (const { x, y } of points) ctx.lineTo(x, y);
      ctx.lineTo(points.at(-1)!.x, baseline);
      ctx.closePath();
      ctx.fillStyle = '#d5ebe7';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const { x, y } of points.slice(1)) ctx.lineTo(x, y);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#15736b';
      ctx.lineJoin = 'round';
      ctx.stroke();
    };
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    draw();
    return () => observer.disconnect();
  }, [buckets, mode]);

  if (!buckets.length) return <p className="muted">No weeks in this date range.</p>;
  const ticks = Math.min(4, buckets.length);
  const tickIndexes = Array.from({ length: ticks }, (_, index) =>
    Math.round(index * (buckets.length - 1) / Math.max(1, ticks - 1)));
  return <>
    <canvas ref={canvas} role="img" className="trend-canvas"
      aria-label={`Weekly trips, ${mode} chart. ${buckets.map(({ label, count }) => `${label}: ${count}`).join(', ')}`} />
    <div className="chart-ticks" aria-hidden="true">
      {tickIndexes.map((index) => <span key={buckets[index].key}
        style={{ left: `${(index + 0.5) / buckets.length * 100}%` }}>{buckets[index].label}</span>)}
    </div>
  </>;
}

function Breakdown({ buckets }: { buckets: Bucket[] }) {
  const max = Math.max(1, ...buckets.map(({ count }) => count));
  return <ul className="bar-chart">
    {buckets.map(({ key, label, count }) => <li key={key}>
      <span>{label}</span><span className="bar-track" aria-hidden="true">
        <span style={{ width: `${count / max * 100}%` }} />
      </span><strong>{count}</strong>
    </li>)}
  </ul>;
}

export function Charts({ charts, mode, windowLabel, onMode }: {
  charts: DashboardResult['charts']; mode: TrendMode; windowLabel: string; onMode: (mode: TrendMode) => void;
}) {
  const breakdowns = [
    ['Station activity', charts.station],
    ['Day of week', charts.dayOfWeek],
    ['Ride duration', charts.duration],
    ['Bike type', charts.bikeType],
  ] as const;
  return <div className="chart-grid">
    <figure className="chart-card wide" data-testid="dashboard-chart">
      <figcaption className="panel-heading">
        <div><h3>Weekly trend</h3><small>{windowLabel}</small></div>
        <div className="chart-toggle" role="group" aria-label="Trend display">
          <button type="button" aria-pressed={mode === 'line'} onClick={() => onMode('line')}>Line</button>
          <button type="button" aria-pressed={mode === 'bar'} onClick={() => onMode('bar')}>Bars</button>
        </div>
      </figcaption>
      <WeeklyTrend buckets={charts.weekly} mode={mode} />
    </figure>
    {breakdowns.map(([title, buckets]) => <figure className="chart-card" key={title} data-testid="dashboard-chart">
      <figcaption><h3>{title}</h3></figcaption><Breakdown buckets={buckets} />
    </figure>)}
  </div>;
}
