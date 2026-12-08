import type { TrendPoint, PeriodTotals } from "@/lib/queries/stats-dimensions";
import type { LoadAllocations } from "@/lib/queries/stats";
import { miles as fmtMiles, money } from "@/lib/format";
import { TrendEmptyRateChart } from "./charts/trend-charts";

/**
 * 中央底带：空驶主仪表（大读数 + 琥珀 meter + 去向摘要）与近 8 周期
 * 空驶率迷你走势并排——地图看「在哪跑」，这条带看「跑得多空」。
 */
export function EmptyRateBand({
  totals,
  allocations,
  trend
}: {
  totals: PeriodTotals;
  allocations: LoadAllocations;
  trend: TrendPoint[];
}) {
  const miles = Number(totals.miles);
  const empty = Number(totals.emptyMiles);
  const rate = miles > 0 ? (empty / miles) * 100 : null;
  const pooled =
    Number(allocations.pooledMiles) > 0 || Number(allocations.pooledPay) > 0;
  const undistributed =
    Number(allocations.undistributedMiles) > 0 || Number(allocations.undistributedPay) > 0;

  return (
    <div className="grid items-center gap-4 px-4 py-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div>
        <div className="text-[11px] font-semibold tracking-[0.14em] text-[#7cc7ff]">
          空驶率 · 本周期
        </div>
        {rate === null ? (
          <div className="mt-2 font-mono text-3xl tabular-nums text-[#eaf5ff]">—</div>
        ) : (
          <>
            <div className="mt-1 flex items-baseline gap-3">
              <span className="font-mono text-4xl leading-none tabular-nums text-[#eaf5ff] [text-shadow:0_0_18px_rgb(231_154_47/45%)]">
                {rate.toFixed(1)}
                <span className="text-xl">%</span>
              </span>
              <span className="font-mono text-[11px] text-[#b7cee6]">
                空驶 {fmtMiles(totals.emptyMiles)} mi · 载货 {fmtMiles((miles - empty).toString())} mi
              </span>
            </div>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"
              role="img"
              aria-label={`空驶率 ${rate.toFixed(1)}%`}
            >
              <div
                className="h-full rounded-full bg-amber"
                style={{ width: `${Math.min(rate, 100)}%` }}
              />
            </div>
          </>
        )}
        <div className="mt-2 space-y-0.5 font-mono text-[11px] leading-relaxed text-[#b7cee6]">
          {pooled && (
            <div>
              已摊入货单 {fmtMiles(allocations.pooledMiles)} mi / {money(allocations.pooledPay)}
            </div>
          )}
          {undistributed ? (
            <div className="text-amber">
              未分摊 {fmtMiles(allocations.undistributedMiles)} mi / {money(allocations.undistributedPay)}（无货单可摊）
            </div>
          ) : (
            rate !== null && !pooled && <div>本周期无纯空跑趟</div>
          )}
        </div>
      </div>
      <div className="h-24 xl:h-28">
        <TrendEmptyRateChart points={trend} compact />
      </div>
    </div>
  );
}
