import { LedgerPanel, LedgerEmpty } from "@/components/ledger";
import { miles as fmtMiles } from "@/lib/format";

/**
 * 01 · 各州里程台账：加油·按州登记口径，保持参考表的字母序。排名视图
 * 在上方仪表区的「各州里程」图。
 */
export function StateMileagePanel({
  stateMiles,
  fixed
}: {
  stateMiles: Array<{ state: string; miles: string }>;
  fixed?: boolean;
}) {
  const stateMilesTotal = stateMiles.reduce((acc, r) => acc + Number(r.miles), 0);
  return (
    <LedgerPanel
      fixed={fixed}
      label={
        <>
          01 · 各州里程
          <b>
            {stateMiles.length > 0
              ? `${stateMiles.length} 州 · 合计 ${fmtMiles(stateMilesTotal.toString())} mi`
              : "未登记"}
          </b>
        </>
      }
    >
      <table className="roster">
        <thead>
          <tr>
            <th>州</th>
            <th className="num">实际 Miles</th>
          </tr>
        </thead>
        <tbody>
          {stateMiles.length === 0 ? (
            <LedgerEmpty colSpan={2}>本周期没有按州加油数据（里程在录入页的「加油 · 按州」区登记）。</LedgerEmpty>
          ) : (
            <>
              {stateMiles.map(row => (
                <tr key={row.state}>
                  <td className="mono">{row.state}</td>
                  <td className="mono num">{fmtMiles(row.miles)}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <strong>州里程合计</strong>
                </td>
                <td className="mono num strong">
                  <strong>{fmtMiles(stateMilesTotal.toString())}</strong>
                </td>
              </tr>
            </>
          )}
        </tbody>
      </table>
    </LedgerPanel>
  );
}
