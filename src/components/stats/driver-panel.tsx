import { LedgerPanel, LedgerEmpty } from "@/components/ledger";
import { miles as fmtMiles, money } from "@/lib/format";
import type { DriverDimRow } from "@/lib/queries/stats-dimensions";

/** 空驶率 = 空驶里程 / 总里程（load_no 实际解析口径），无里程时不可算 */
export function emptyRateOf(miles: string, emptyMiles: string): string {
  const m = Number(miles);
  if (m <= 0) return "—";
  return `${((Number(emptyMiles) / m) * 100).toFixed(1)}%`;
}

/**
 * 03 · 按司机台账：周期内每位司机的趟数/段数/里程/空驶/工资全量对比。
 * 工资 Top 排名视图在上方仪表区的「司机工资」图。
 */
export function DriverPanel({ rows, fixed }: { rows: DriverDimRow[]; fixed?: boolean }) {
  const miles = rows.reduce((acc, r) => acc + Number(r.miles), 0);
  const emptyMiles = rows.reduce((acc, r) => acc + Number(r.emptyMiles), 0);
  const pay = rows.reduce((acc, r) => acc + Number(r.pay), 0);
  const trips = rows.reduce((acc, r) => acc + r.trips, 0);
  const legs = rows.reduce((acc, r) => acc + r.legs, 0);

  return (
    <LedgerPanel
      fixed={fixed}
      label={
        <>
          03 · 按司机
          <b>
            {rows.length > 0
              ? `${rows.length} 人 · ${trips} 趟 · ${fmtMiles(miles.toString())} mi · ${money(pay.toString())}`
              : "本周期无行程"}
          </b>
        </>
      }
    >
      <table className="roster">
        <thead>
          <tr>
            <th>司机</th>
            <th className="num">趟数</th>
            <th className="num">段数</th>
            <th className="num">里程</th>
            <th className="num">空驶里程</th>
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
                <tr key={row.driverId}>
                  <td>{row.driverName}</td>
                  <td className="mono num">{row.trips}</td>
                  <td className="mono num">{row.legs}</td>
                  <td className="mono num">{fmtMiles(row.miles)}</td>
                  <td className="mono num">{fmtMiles(row.emptyMiles)}</td>
                  <td className="mono num">{emptyRateOf(row.miles, row.emptyMiles)}</td>
                  <td className="mono num strong">{money(row.pay)}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <strong>合计</strong>
                </td>
                <td className="mono num strong">
                  <strong>{trips}</strong>
                </td>
                <td className="mono num strong">
                  <strong>{legs}</strong>
                </td>
                <td className="mono num strong">
                  <strong>{fmtMiles(miles.toString())}</strong>
                </td>
                <td className="mono num strong">
                  <strong>{fmtMiles(emptyMiles.toString())}</strong>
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
