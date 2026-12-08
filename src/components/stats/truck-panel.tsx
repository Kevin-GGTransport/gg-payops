import { LedgerPanel, LedgerEmpty } from "@/components/ledger";
import { miles as fmtMiles, money } from "@/lib/format";
import type { TruckDimRow } from "@/lib/queries/stats-dimensions";
import { emptyRateOf } from "./driver-panel";

/**
 * 05 · 按车辆台账：按行程腿快照的车号（truck_snapshot）汇总。快照缺失
 * 的腿进「未记录」桶，不并入任何真实车号。
 */
export function TruckPanel({ rows, fixed }: { rows: TruckDimRow[]; fixed?: boolean }) {
  const miles = rows.reduce((acc, r) => acc + Number(r.miles), 0);
  const emptyMiles = rows.reduce((acc, r) => acc + Number(r.emptyMiles), 0);
  const pay = rows.reduce((acc, r) => acc + Number(r.pay), 0);

  return (
    <LedgerPanel
      fixed={fixed}
      label={
        <>
          05 · 按车辆
          <b>
            {rows.length > 0
              ? `${rows.length} 台 · ${fmtMiles(miles.toString())} mi · ${money(pay.toString())}`
              : "本周期无行程"}
          </b>
        </>
      }
    >
      <table className="roster">
        <thead>
          <tr>
            <th>车号</th>
            <th className="num">司机数</th>
            <th className="num">趟数</th>
            <th className="num">段数</th>
            <th className="num">里程</th>
            <th className="num">空驶率</th>
            <th className="num">工资合计</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <LedgerEmpty colSpan={7}>本周期没有行程。</LedgerEmpty>
          ) : (
            <>
              {rows.map(row => (
                <tr key={row.truckCode || "未记录"}>
                  <td className="mono strong">{row.truckCode || "未记录"}</td>
                  <td className="mono num">{row.drivers}</td>
                  <td className="mono num">{row.trips}</td>
                  <td className="mono num">{row.legs}</td>
                  <td className="mono num">{fmtMiles(row.miles)}</td>
                  <td className="mono num">{emptyRateOf(row.miles, row.emptyMiles)}</td>
                  <td className="mono num strong">{money(row.pay)}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <strong>合计</strong>
                </td>
                <td className="mono num">&nbsp;</td>
                <td className="mono num">&nbsp;</td>
                <td className="mono num">&nbsp;</td>
                <td className="mono num strong">
                  <strong>{fmtMiles(miles.toString())}</strong>
                </td>
                <td className="mono num strong">
                  <strong>{emptyRateOf(miles.toString(), emptyMiles.toString())}</strong>
                </td>
                <td className="mono num strong">
                  <strong>{money(pay.toString())}</strong>
                </td>
              </tr>
            </>
          )}
        </tbody>
      </table>
    </LedgerPanel>
  );
}
