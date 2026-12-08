import { LedgerPanel, LedgerEmpty } from "@/components/ledger";
import { miles as fmtMiles, money } from "@/lib/format";
import type { LoadAllocations } from "@/lib/queries/stats";

/** "2026-11-07" -> "11/7" like the reference sheet's trip labels */
function mdOf(iso: string) {
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
}

/**
 * 02 附 · 空跑趟明细：本周期每一段纯空跑（整趟无柜号）的去向——已摊入 /
 * 未回 Base / 无货单可摊，让 Phase-2 摊了什么、剩多少一眼可对。
 */
export function EmptyRunPanel({
  allocations,
  fixed
}: {
  allocations: LoadAllocations;
  fixed?: boolean;
}) {
  const { emptyRows } = allocations;
  const milesTotal = emptyRows.reduce((acc, r) => acc + Number(r.miles), 0);
  const payTotal = emptyRows.reduce((acc, r) => acc + Number(r.pay), 0);
  const undistributed = Number(allocations.undistributedMiles) > 0 || Number(allocations.undistributedPay) > 0;

  return (
    <LedgerPanel
      fixed={fixed}
      label={
        <>
          02 附 · 空跑趟明细
          <b>
            {emptyRows.length > 0
              ? `${emptyRows.length} 趟纯空跑 · 已摊入 ${fmtMiles(allocations.pooledMiles)} mi / ${money(allocations.pooledPay)}${
                  undistributed
                    ? ` · 未分摊 ${fmtMiles(allocations.undistributedMiles)} mi / ${money(allocations.undistributedPay)}`
                    : ""
                }`
              : "本周期无纯空跑"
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
            <th className="num">Miles</th>
            <th className="num">工资</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          {emptyRows.length === 0 ? (
            <LedgerEmpty colSpan={5}>本周期没有整趟全空的行程。</LedgerEmpty>
          ) : (
            <>
              {emptyRows.map(row => (
                <tr key={`${row.driverId}-${row.tripNo}`}>
                  <td>{row.driverName}</td>
                  <td className="mono">{mdOf(row.tripDate)} · 第{row.tripNo}趟</td>
                  <td className="mono num">{fmtMiles(row.miles)}</td>
                  <td className="mono num">{money(row.pay)}</td>
                  <td className={row.status === "已摊入" ? "" : "text-amber-600"}>{row.status}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={2}>
                  <strong>空跑合计</strong>
                </td>
                <td className="mono num strong">
                  <strong>{fmtMiles(milesTotal.toString())}</strong>
                </td>
                <td className="mono num strong">
                  <strong>{money(payTotal.toString())}</strong>
                </td>
                <td>&nbsp;</td>
              </tr>
            </>
          )}
        </tbody>
      </table>
    </LedgerPanel>
  );
}
