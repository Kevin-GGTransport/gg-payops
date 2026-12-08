import { LedgerPanel, LedgerEmpty } from "@/components/ledger";
import { miles as fmtMiles, money } from "@/lib/format";
import { LANE_LIMIT, type LaneDimRow } from "@/lib/queries/stats-dimensions";

/**
 * 06 · 按路线：起点→终点 lane 的段数/里程/工资汇总，按里程降序取前
 * LANE_LIMIT 条（cap 注明截断）；自由文本端点（无地点档案）显示为 ·。
 */
export function LanePanel({ rows, fixed }: { rows: LaneDimRow[]; fixed?: boolean }) {
  const miles = rows.reduce((acc, r) => acc + Number(r.miles), 0);
  const legs = rows.reduce((acc, r) => acc + r.legs, 0);
  const truncated = rows.length >= LANE_LIMIT;

  return (
    <LedgerPanel
      fixed={fixed}
      label={
        <>
          06 · 按路线
          <b>
            {rows.length > 0
              ? `${rows.length} 条路线${truncated ? "（前 30）" : ""} · ${legs} 段 · ${fmtMiles(miles.toString())} mi`
              : "本周期无行程"}
          </b>
        </>
      }
    >
      <table className="roster">
        <thead>
          <tr>
            <th>起点</th>
            <th>终点</th>
            <th className="num">段数</th>
            <th className="num">里程</th>
            <th className="num">工资合计</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <LedgerEmpty colSpan={5}>本周期没有行程。</LedgerEmpty>
          ) : (
            rows.map(row => (
              <tr key={`${row.fromCode}→${row.toCode}`}>
                <td className="mono">{row.fromCode}</td>
                <td className="mono">{row.toCode}</td>
                <td className="mono num">{row.legs}</td>
                <td className="mono num">{fmtMiles(row.miles)}</td>
                <td className="mono num strong">{money(row.pay)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </LedgerPanel>
  );
}
