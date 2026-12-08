import { LedgerPanel, LedgerEmpty } from "@/components/ledger";
import { miles as fmtMiles, money } from "@/lib/format";
import type { OperationDimRow } from "@/lib/queries/stats-dimensions";

/**
 * 04 · 按操作类型台账：每种操作的段数/里程/工资分布。载货/空驶以
 * load_no 实际解析为准（与 02 分摊、空驶率同口径）；字典的
 * requires_load 仅作参考列，两口径打架时同表可见。堆积构成图在上方
 * 仪表区的「空驶构成」。
 */
export function OperationPanel({ rows, fixed }: { rows: OperationDimRow[]; fixed?: boolean }) {
  const miles = rows.reduce((acc, r) => acc + Number(r.miles), 0);
  const loadedMiles = rows.reduce((acc, r) => acc + Number(r.loadedMiles), 0);
  const emptyMiles = miles - loadedMiles;
  const pay = rows.reduce((acc, r) => acc + Number(r.pay), 0);
  const legs = rows.reduce((acc, r) => acc + r.legs, 0);

  return (
    <LedgerPanel
      fixed={fixed}
      label={
        <>
          04 · 按操作类型
          <b>
            {rows.length > 0
              ? `${rows.length} 类 · ${legs} 段 · 载货 ${fmtMiles(loadedMiles.toString())} mi · 空驶 ${fmtMiles(emptyMiles.toString())} mi · ${money(pay.toString())}`
              : "本周期无行程"}
          </b>
        </>
      }
    >
      <table className="roster">
        <thead>
          <tr>
            <th>操作</th>
            <th>名称</th>
            <th className="num">段数</th>
            <th className="num">里程</th>
            <th className="num">载货里程</th>
            <th className="num">空驶里程</th>
            <th className="num">工资合计</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <LedgerEmpty colSpan={7}>本周期没有行程。</LedgerEmpty>
          ) : (
            <>
              {rows.map(row => (
                <tr key={row.code}>
                  <td className="mono strong">{row.code}</td>
                  <td>{row.label ?? "—"}{row.requiresLoad ? "" : "（免柜）"}</td>
                  <td className="mono num">{row.legs}</td>
                  <td className="mono num">{fmtMiles(row.miles)}</td>
                  <td className="mono num">{fmtMiles(row.loadedMiles)}</td>
                  <td className="mono num">{fmtMiles((Number(row.miles) - Number(row.loadedMiles)).toString())}</td>
                  <td className="mono num strong">{money(row.pay)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={2}>
                  <strong>合计</strong>
                </td>
                <td className="mono num strong">
                  <strong>{legs}</strong>
                </td>
                <td className="mono num strong">
                  <strong>{fmtMiles(miles.toString())}</strong>
                </td>
                <td className="mono num strong">
                  <strong>{fmtMiles(loadedMiles.toString())}</strong>
                </td>
                <td className="mono num strong">
                  <strong>{fmtMiles(emptyMiles.toString())}</strong>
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
