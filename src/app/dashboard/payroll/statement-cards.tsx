"use client";

import Link from "next/link";

import { StatementStatusBadge } from "@/components/badges";
import { Button } from "@/components/ui/button";
import { StatusActionButton } from "@/components/status-action-button";
import { miles as fmtMiles, money, shortPeriod } from "@/lib/format";
import type { StatementListRow } from "@/lib/queries/statements";
import { confirmDriverStatement } from "./actions";

/**
 * VERIFIED -> DONE straight from the card, mirroring the ledger's confirm
 * button: same action, same toasts, a confirm dialog guarding the tap.
 */
function ConfirmCardButton({ statementId }: { statementId: string }) {
  return (
    <StatusActionButton
      statementId={statementId}
      action={confirmDriverStatement}
      size="lg"
      className="h-11 flex-1 px-4 text-[15px]"
      labels={{
        title: "标记司机确认？",
        description: "标记后金额冻结留档、行程只读；如需修改须「退回编辑」后重新确认。",
        confirmLabel: "司机确认",
        pendingLabel: "确认中…",
        trigger: "司机确认",
        successToast: "司机已确认",
        failureToast: "标记失败，请重试"
      }}
    />
  );
}

/**
 * The driver's own payroll on phones: one card per period (the ledger row,
 * transposed). Header = period + status + leg summary, then a navy pay band
 * (the gauge strip's mobile echo, amber figure on navy), then the actions.
 * md+ the page keeps the full period rollup - this list never shows there.
 */
export function StatementCards({
  statements,
  canConfirm,
  empty
}: {
  statements: StatementListRow[];
  /** Convenience only - the action re-checks permissions server-side */
  canConfirm: boolean;
  empty: string;
}) {
  return (
    <div className="grid gap-3 md:hidden">
      {statements.length === 0 && (
        <p className="panel px-4 py-6 text-center text-[13px] text-muted-foreground">
          {empty}
        </p>
      )}
      {statements.map(s => {
        const pay = Number(s.total_pay) + Number(s.total_custom_fees);
        const fees = Number(s.total_custom_fees);
        const drifted =
          s.status === "DONE" && Number(s.live_pay) !== Number(s.total_pay);
        return (
          <article key={s.id} className="panel">
            <div className="px-4 pt-3.5 pb-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-sm font-semibold">
                  {shortPeriod(s.period_start, s.period_end)}
                </span>
                {s.status && (
                  <StatementStatusBadge
                    status={s.status}
                    edited={drifted}
                  />
                )}
              </div>
              <p className="m-0 mt-1.5 text-xs text-muted-foreground">
                {s.leg_count} 段 · {fmtMiles(s.total_miles)} mi · {s.trip_days} 天
                {s.trucks ? ` · 车号 ${s.trucks}` : ""}
              </p>
              {/* Money drift is the actionable signal here (the permanent
                  audit flag also fires for sanctioned fee edits, which need
                  no re-check) */}
              {drifted && (
                <p className="m-0 mt-1.5 text-xs text-red-600">
                  司机确认后行程有改动，请复核；实时工资 {money(s.live_pay)}
                </p>
              )}
            </div>
            <div className="flex items-end justify-between gap-3 bg-navy px-4 py-3">
              <span className="text-xs text-slate-400">
                本期应付
                {fees !== 0 && (
                  <span className="ml-1.5 text-[11px]">
                    （含费用 {money(s.total_custom_fees)}）
                  </span>
                )}
              </span>
              <strong className="font-mono text-2xl leading-none font-semibold text-amber tabular-nums">
                {money(String(pay))}
              </strong>
            </div>
            <div className="flex gap-2.5 px-4 py-3">
              <Button className="h-11 flex-1 bg-route text-[15px] hover:bg-route/90" asChild>
                <Link href={`/dashboard/trips/${s.driver_id}?period=${s.period_start}`}>
                  查看详情
                </Link>
              </Button>
              {canConfirm && s.id && s.status === "VERIFIED" && (
                <ConfirmCardButton statementId={s.id} />
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
