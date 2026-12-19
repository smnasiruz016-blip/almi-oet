// RR-472 · Score estimates over time: four small charts, one per sub-test, on one shared 0–500 scale. No composite line, because
// OET scores each sub-test on its own. Each dot is the middle of an estimate and the thin bar through it is the whole range, so
// the chart is no more certain than the estimate. Server-rendered SVG: a native tooltip on each point and a table underneath.
import { formatDateUTC } from "@/lib/format-date";
import { SUBTEST_LABEL } from "@/lib/oet/types";
import { SUBTESTS } from "@/lib/oet/study-plan";
import type { ScoreHistory, ScorePoint } from "@/lib/oet/study-plan-data";

const W = 320, H = 150, L = 34, R = 10, T = 10, B = 22;
const y = (v: number) => T + (1 - v / 500) * (H - T - B);

function Plot({ points, target, label }: { points: ScorePoint[]; target: number; label: string }) {
  const x = (i: number) => (points.length === 1 ? (L + W - R) / 2 : L + 8 + (i * (W - L - R - 16)) / (points.length - 1));
  const last = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full" role="img" aria-label={`${label}: ${points.length} estimate(s), the latest ${last.lo} to ${last.hi} on the 0 to 500 scale`}>
      {[0, 250, 500].map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="stroke-almi-bg-peach" strokeWidth={1} />
          <text x={L - 6} y={y(v) + 3.5} textAnchor="end" className="fill-almi-text-muted" fontSize={10}>{v}</text>
        </g>
      ))}
      <line x1={L} x2={W - R} y1={y(target)} y2={y(target)} className="stroke-almi-text-muted" strokeWidth={1} strokeDasharray="4 3" />
      <text x={W - R} y={y(target) - 4} textAnchor="end" className="fill-almi-text-muted" fontSize={10}>target {target}</text>
      {points.map((p, i) => <line key={i} x1={x(i)} x2={x(i)} y1={y(p.hi)} y2={y(p.lo)} className="stroke-almi-teal" strokeOpacity={0.3} strokeWidth={3} strokeLinecap="round" />)}
      {points.length > 1 && <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} fill="none" className="stroke-almi-teal" strokeWidth={2} strokeLinejoin="round" />}
      {points.map((p, i) => (
        <g key={i} data-score-point>
          <circle cx={x(i)} cy={y(p.value)} r={4} className="fill-almi-teal stroke-almi-paper" strokeWidth={2} />
          <rect x={x(i) - 8} y={T} width={16} height={H - T - B} fill="transparent">
            <title>{`${formatDateUTC(p.at)}: ${p.lo}–${p.hi}`}</title>
          </rect>
        </g>
      ))}
      <text x={L} y={H - 6} className="fill-almi-text-muted" fontSize={10}>{points.length > 1 ? formatDateUTC(points[0].at) : ""}</text>
      <text x={W - R} y={H - 6} textAnchor="end" className="fill-almi-text-muted" fontSize={10}>{formatDateUTC(last.at)}</text>
    </svg>
  );
}

export function ScoreChart({ history, target }: { history: ScoreHistory; target: number }) {
  if (SUBTESTS.every((s) => history[s].length === 0)) return null;
  return (
    <section className="mt-6" data-testid="score-chart">
      <h2 className="text-sm font-bold uppercase tracking-wider text-almi-text-muted">Your estimates over time</h2>
      <p className="mt-1 text-xs text-almi-text-muted">Each dot is one answer you submitted; the bar behind it is the full estimated range. Up to 20 of your latest results in each sub-test.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {SUBTESTS.map((s) => (
          <figure key={s} data-chart-subtest={s} className="rounded-2xl border border-almi-bg-peach bg-almi-paper px-4 py-4">
            <figcaption className="text-sm font-semibold text-almi-ink">{SUBTEST_LABEL[s]}</figcaption>
            {history[s].length > 0 ? <Plot points={history[s]} target={target} label={SUBTEST_LABEL[s]} /> : <p className="mt-2 text-sm text-almi-text-muted">Not practised yet.</p>}
          </figure>
        ))}
      </div>
      <details className="mt-3 rounded-2xl border border-almi-bg-peach bg-almi-paper">
        <summary className="flex min-h-[44px] cursor-pointer items-center px-4 text-sm font-semibold text-almi-ink">Show the numbers</summary>
        <div className="overflow-x-auto px-4 pb-4">
          <table className="w-full text-left text-sm text-almi-text">
            <thead><tr><th scope="col" className="py-1 pr-3">Sub-test</th><th scope="col" className="py-1 pr-3">Date</th><th scope="col" className="py-1">Estimate</th></tr></thead>
            <tbody>
              {SUBTESTS.flatMap((s) => history[s].map((p, i) => (
                <tr key={`${s}${i}`} className="border-t border-almi-bg-peach"><td className="py-1 pr-3">{SUBTEST_LABEL[s]}</td><td className="py-1 pr-3">{formatDateUTC(p.at)}</td><td className="py-1">{p.lo}–{p.hi}</td></tr>
              )))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
