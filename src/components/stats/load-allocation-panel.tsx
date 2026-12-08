import { LedgerPanel, LedgerEmpty } from "@/components/ledger";
import { miles as fmtMiles, money } from "@/lib/format";
import type { LoadAllocations } from "@/lib/queries/stats";

/** "2026-11-07" -> "11/7" like the reference sheet's trip labels */
function mdOf(iso: string) {
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
}

/**
 * 02 · 按趟分摊至 Load #（主表）：Phase-1 趟内分摊 + Phase-2 空跑摊入并排
 * 展示——趟内 Miles 是本趟柜号权重的结果，摊入列是该货单吃进的纯空跑成本，
 * 分摊列是两者之和（表内合计行的数）。未回 Base 的趟数字隐藏但行保留。
 */
export function LoadAllocationPanel({
  allocations,
  fixed
}: {
  allocations: LoadAllocations;
  fixed?: boolean;
}) {
  const loads = allocations.rows;
  const hasPool = Number(allocations.pooledMiles) > 0 || Number(allocations.pooledPay) > 0;
  // 未回 Base rows keep their numbers hidden - totals only count closed trips
  const loadsMilesTotal = loads.reduce((acc, r) => acc + (r.unreturned ? 0 : Number(r.miles)), 0);
  const loadsPayTotal = loads.reduce((acc, r) => acc + (r.unreturned ? 0 : Number(r.payAmount)), 0);

  return (
    <LedgerPanel
      fixed={fixed}
      label={
        <>
          02 · 按趟分摊至 Load #
          <b>
            {allocations.tripCount > 0
              ? `${allocations.tripCount} 趟 · ${loads.length} 单 · ${fmtMiles(loadsMilesTotal.toString())} mi · ${money(loadsPayTotal.toString())}${
                  hasPool
                    ? ` · 含空跑摊入 ${fmtMiles(allocations.pooledMiles)} mi / ${money(allocations.pooledPay)}`
                    : ""
                }${allocations.unreturnedCount > 0 ? ` · ${allocations.unreturnedCount} 趟未回 Base` : ""}`
              : "本周期无行程"
            }
          </b>
        </>
      }
    >
      <table className="roster">
        <thead>
          <tr>
            <th>司机</th>
            <th>行程</th>
            <th>Load #</th>
            <th className="num">趟内占比</th>
            <th className="num">趟内 Miles</th>
            <th className="num">摊入 Miles</th>
            <th className="num">分摊 Miles</th>
            <th className="num">摊入工资</th>
            <th className="num">分摊工资</th>
          </tr>
        </thead>
        <tbody>
          {allocations.tripCount === 0 ? (
            <LedgerEmpty colSpan={9}>本周期没有行程。</LedgerEmpty>
          ) : loads.length === 0 ? (
            <LedgerEmpty colSpan={9}>本周期行程没有挂柜号，无可分摊货单。</LedgerEmpty>
          ) : (
            <>
              {loads.map(row => (
                <tr key={`${row.driverId}-${row.tripNo}-${row.loadNo}`}>
                  <td>{row.driverName}</td>
                  <td className="mono">{mdOf(row.tripDate)} · 第{row.tripNo}趟</td>
                  <td className="mono">{row.loadNo || "—"}</td>
                  <td className="mono num">{row.unreturned ? "—" : row.share}</td>
                  <td className="mono num">
                    {row.unreturned ? <span className="text-amber-600">未回 Base</span> : fmtMiles(row.tripMiles)}
                  </td>
                  <td className="mono num">
                    {row.unreturned || (!hasPool && Number(row.emptyMiles) === 0)
                      ? "—"
                      : fmtMiles(row.emptyMiles)}
                  </td>
                  <td className="mono num">{row.unreturned ? <span className="text-amber-600">未回 Base</span> : fmtMiles(row.miles)}</td>
                  <td className="mono num">
                    {row.unreturned || (!hasPool && Number(row.emptyPay) === 0)
                      ? "—"
                      : money(row.emptyPay)}
                  </td>
                  <td className="mono num">{row.unreturned ? <span className="text-amber-600">未回 Base</span> : money(row.payAmount)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={6}>
                  <strong>货单合计</strong>
                </td>
                <td className="mono num strong">
                  <strong>{fmtMiles(loadsMilesTotal.toString())}</strong>
                </td>
                <td className="mono num">&nbsp;</td>
                <td className="mono num strong">
                  <strong>{money(loadsPayTotal.toString())}</strong>
                </td>
              </tr>
              {(Number(allocations.undistributedMiles) > 0 || Number(allocations.undistributedPay) > 0) && (
                <tr>
                  <td colSpan={6}>
                    <strong>空跑未分摊（司机本周期无货单）</strong>
                  </td>
                  <td className="mono num strong">
                    <strong>{fmtMiles(allocations.undistributedMiles)}</strong>
                  </td>
                  <td className="mono num">&nbsp;</td>
                  <td className="mono num strong">
                    <strong>{money(allocations.undistributedPay)}</strong>
                  </td>
                </tr>
              )}
            </>
          )}
        </tbody>
      </table>
    </LedgerPanel>
  );
}
