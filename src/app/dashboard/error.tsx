"use client";

import { useEffect } from "react";

export default function DashboardError({
  error,
  retry
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    // Full detail stays in the console; the UI never surfaces it raw
    // (client-thrown messages can be English framework text)
    console.error(error);
  }, [error]);

  return (
    <div className="error-boundary" role="alert">
      <h2>页面加载出错</h2>
      <p>发生了意外错误，请重试；若持续出现，请把下面的编号发给管理员。</p>
      {error.digest && <p className="font-mono text-xs text-muted-foreground">错误编号：{error.digest}</p>}
      <button className="button button-dark" onClick={() => retry()}>重试</button>
    </div>
  );
}
