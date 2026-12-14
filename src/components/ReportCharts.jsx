import './ReportCharts.css';

const currency = (value) => `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const compact = (value) => `${value < 0 ? '−' : ''}₹${new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(Math.abs(value))}`;
const series = [
  { key: 'revenue', label: 'Revenue', color: '#087f68' },
  { key: 'investment', label: 'Investment', color: '#8b6ce0' },
  { key: 'profit', label: 'Profit / loss', color: '#e59a32' },
];

function Legend() {
  return <div className="report-chart-legend">{series.map((item) => (
    <span key={item.key}><i style={{ background: item.color }} />{item.label}</span>
  ))}</div>;
}

function Plot({ rows, trend = false }) {
  const width = Math.max(600, rows.length * (trend ? 85 : 125));
  const left = 76;
  const right = width - 24;
  const top = 20;
  const bottom = 220;
  const values = rows.flatMap((row) => series.map((item) => row[item.key]));
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const padding = (max - min) * 0.08;
  const low = min < 0 ? min - padding : 0;
  const high = max + padding;
  const y = (value) => bottom - ((value - low) / (high - low)) * (bottom - top);
  const step = (right - left) / rows.length;
  const x = (index) => left + step * (index + 0.5);
  const barWidth = Math.min(22, step / 5);

  return <>
    <Legend />
    <div className="report-chart-scroll" tabIndex={0} role="region" aria-label={`${trend ? 'Monthly trend' : 'Cycle comparison'} chart. Scroll horizontally to view all records.`}>
      <svg viewBox={`0 0 ${width} 288`} style={{ minWidth: width }} role="img" aria-label={trend ? 'Monthly revenue, investment and profit trend in rupees' : 'Revenue, investment and profit by cycle in rupees'}>
        <title>{trend ? 'Monthly financial trend' : 'Cycle financial comparison'}</title>
        <desc>{rows.map((row) => `${row.label}: ${series.map((item) => `${item.label} ${currency(row[item.key])}`).join(', ')}`).join('; ')}</desc>
        {Array.from({ length: 5 }, (_, index) => {
          const value = low + ((high - low) * index) / 4;
          return <g key={index}>
            <line x1={left} x2={right} y1={y(value)} y2={y(value)} stroke="#e4ede9" strokeDasharray="4 4" />
            <text x={left - 10} y={y(value) + 4} textAnchor="end" fill="#617b72" fontSize="11">{compact(value)}</text>
          </g>;
        })}
        <line x1={left} x2={right} y1={y(0)} y2={y(0)} stroke="#a8beb5" />
        {series.map((item, seriesIndex) => <g key={item.key}>
          {trend && <polyline points={rows.map((row, index) => `${x(index)},${y(row[item.key])}`).join(' ')} fill="none" stroke={item.color} strokeWidth="3" strokeLinejoin="round" />}
          {rows.map((row, index) => {
            const value = row[item.key];
            const tooltip = `${row.label} · ${item.label}: ${currency(value)}`;
            return trend
              ? <circle key={row.label} cx={x(index)} cy={y(value)} r="5" fill={item.color} stroke="white" strokeWidth="2"><title>{tooltip}</title></circle>
              : <rect key={row.label} x={x(index) + (seriesIndex - 1.5) * barWidth} y={Math.min(y(0), y(value))} width={barWidth - 3} height={Math.abs(y(value) - y(0))} rx="3" fill={item.color}><title>{tooltip}</title></rect>;
          })}
        </g>)}
        {rows.map((row, index) => <text key={row.label} x={x(index)} y={250} textAnchor="middle" fill="#46665a" fontSize="11">
          <title>{row.label}</title>{row.label.length > 19 ? `${row.label.slice(0, 17)}…` : row.label}
        </text>)}
      </svg>
    </div>
  </>;
}

export function CostDonut({ items }) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return <p className="report-chart-empty">No costs recorded for these filters.</p>;
  return <div className="report-cost-donut">
    <svg viewBox="0 0 220 220" role="img" aria-label={`Cost breakdown. ${items.map((item) => `${item.label}: ${currency(item.value)}`).join('; ')}`}>
      <circle cx="110" cy="110" r="80" fill="none" stroke="#edf3ef" strokeWidth="24" />
      {items.map((item, index) => {
        if (item.value <= 0) return null;
        const percent = (item.value / total) * 100;
        const start = items.slice(0, index).reduce((sum, previous) => sum + previous.value, 0) / total * 100;
        return <circle key={item.label} cx="110" cy="110" r="80" pathLength="100" fill="none" stroke={item.color} strokeWidth="24" strokeDasharray={`${percent} ${100 - percent}`} strokeDashoffset={-start} transform="rotate(-90 110 110)">
          <title>{`${item.label}: ${currency(item.value)} (${percent.toFixed(1)}%)`}</title>
        </circle>;
      })}
      <text x="110" y="105" textAnchor="middle" fill="#617b72" fontSize="12">Total investment</text>
      <text x="110" y="129" textAnchor="middle" fill="#153c2e" fontSize="19" fontWeight="700">{compact(total)}</text>
    </svg>
  </div>;
}

export default function ReportCharts({ cycles, months }) {
  return <section className="report-charts-grid" aria-label="Financial charts">
    {[
      { title: 'Revenue, investment & profit by cycle', detail: 'Compare financial performance across the selected cycles.', rows: cycles },
      { title: 'Monthly financial trend', detail: 'Revenue and costs grouped by transaction month.', rows: months, trend: true },
    ].map((chart) => <div className="glass-surface report-chart-card" key={chart.title}>
      <h2>{chart.title}</h2><p>{chart.detail}</p>
      {chart.rows.some((row) => series.some((item) => row[item.key] !== 0))
        ? <Plot rows={chart.rows} trend={chart.trend} />
        : <div className="report-chart-empty">No financial activity for the selected filters.</div>}
    </div>)}
  </section>;
}
