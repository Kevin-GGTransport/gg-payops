import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * 驾驶舱面板壳：深色玻璃 + 四角括号（.cv-panel chrome 见 globals.css）。
 * 标题行左侧是面板名，右侧是 muted 摘要；body 默认弹性填充（图表 h-full）。
 */
export function CvPanel({
  title,
  note,
  children,
  className
}: {
  title: ReactNode;
  note?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("cv-panel flex flex-col", className)}>
      <div className="cv-title">
        <span>{title}</span>
        {note ? <b>{note}</b> : null}
      </div>
      <div className="min-h-0 flex-1 p-2">{children}</div>
    </div>
  );
}
