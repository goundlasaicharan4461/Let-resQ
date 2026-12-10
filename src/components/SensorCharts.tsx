import React from 'react';
import { SensorReading } from '../../shared/types/index.ts';

interface SensorChartProps {
  title: string;
  unit: string;
  readings: SensorReading[];
  warningThreshold: number;
  criticalThreshold: number;
  accentColor: string;
}

export const SensorTrendChart: React.FC<SensorChartProps> = ({
  title,
  unit,
  readings,
  warningThreshold,
  criticalThreshold,
  accentColor,
}) => {
  const ordered = [...readings].reverse().slice(-10);
  const width = 460;
  const height = 160;
  const padL = 38;
  const padR = 16;
  const padT = 18;
  const padB = 26;

  if (ordered.length === 0) {
    return (
      <div className="resq-card rounded-xl p-5">
        <h3 className="font-display text-base font-semibold">{title}</h3>
        <p className="mt-8 text-center text-xs text-[var(--muted)]">
          No validated telemetry readings recorded yet.
        </p>
      </div>
    );
  }

  const maxData = Math.max(...ordered.map((r) => r.value), criticalThreshold * 1.1, 1);
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toX = (idx: number) =>
    ordered.length === 1 ? padL + plotW / 2 : padL + (idx / (ordered.length - 1)) * plotW;
  const toY = (val: number) => padT + plotH - (Math.min(val, maxData) / maxData) * plotH;

  const points = ordered.map((r, i) => `${toX(i).toFixed(1)},${toY(r.value).toFixed(1)}`).join(' ');
  const warnY = toY(warningThreshold);
  const critY = toY(criticalThreshold);
  const latest = ordered[ordered.length - 1];

  return (
    <div className="resq-card rounded-xl p-5">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-semibold text-[var(--text)]">{title}</h3>
          <p className="text-xs text-[var(--muted)]">
            {latest.isDemo ? 'DEMO SERIES' : 'LIVE TELEMETRY'} · Warn {warningThreshold} {unit} · Crit{' '}
            {criticalThreshold} {unit}
          </p>
        </div>
        <div className="text-right">
          <span className="font-mono-tabular text-xl font-bold" style={{ color: accentColor }}>
            {latest.value} {unit}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-4 w-full overflow-visible"
        role="img"
        aria-label={`${title} historical trend chart`}
      >
        {/* Grid lines */}
        <line x1={padL} y1={padT} x2={padL} y2={height - padB} stroke="rgba(173,205,211,0.18)" />
        <line x1={padL} y1={height - padB} x2={width - padR} y2={height - padB} stroke="rgba(173,205,211,0.18)" />

        {/* Warning Threshold */}
        <line
          x1={padL}
          y1={warnY}
          x2={width - padR}
          y2={warnY}
          stroke="#ffad75"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        <text x={padL - 4} y={warnY + 3} textAnchor="end" fill="#ffad75" fontSize="9" fontFamily="JetBrains Mono">
          {warningThreshold}
        </text>

        {/* Critical Threshold */}
        <line
          x1={padL}
          y1={critY}
          x2={width - padR}
          y2={critY}
          stroke="#ff6877"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text x={padL - 4} y={critY + 3} textAnchor="end" fill="#ff6877" fontSize="9" fontFamily="JetBrains Mono">
          {criticalThreshold}
        </text>

        {/* Line Path */}
        {ordered.length > 1 && (
          <polyline
            fill="none"
            stroke={accentColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={points}
          />
        )}

        {/* Data Points */}
        {ordered.map((r, i) => {
          const cx = toX(i);
          const cy = toY(r.value);
          const timeLabel = new Date(r.timestamp).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <g key={r.id}>
              <circle cx={cx} cy={cy} r="4" fill="#08131b" stroke={accentColor} strokeWidth="2">
                <title>{`${r.sensorId}: ${r.value} ${r.unit} at ${timeLabel}`}</title>
              </circle>
              {(i === 0 || i === ordered.length - 1 || i === Math.floor(ordered.length / 2)) && (
                <text
                  x={cx}
                  y={height - 8}
                  textAnchor="middle"
                  fill="#8da5aa"
                  fontSize="9"
                  fontFamily="JetBrains Mono"
                >
                  {timeLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
};
