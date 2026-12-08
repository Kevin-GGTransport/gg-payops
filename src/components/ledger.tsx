import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * `fixed` = 驾驶舱等高卡：表体固定高度（.panel-fixed，内部滚动 + 表头
 * 吸顶），让同一行/同一区的卡片底边严格对齐，不随行数参差。
 */
export function LedgerPanel({
  label,
  children,
  fixed
}: {
  label?: ReactNode;
  children: ReactNode;
  fixed?: boolean;
}) {
  return (
    <div className={cn("panel", fixed && "panel-fixed")}>
      {label ? <div className="panel-cap">{label}</div> : null}
      <div className="table-wrap">{children}</div>
    </div>
  );
}

export function LedgerEmpty({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="empty">{children}</td>
    </tr>
  );
}
