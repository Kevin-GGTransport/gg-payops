"use client";

import * as React from "react";
import Link from "next/link";
import { type ColumnDef } from "@tanstack/react-table";

import { StatusPill } from "@/components/badges";
import { Button } from "@/components/ui/button";
import { inactiveRowClass, RosterTable, useRosterTable } from "@/components/roster-table";
import { SubmitButton } from "@/components/submit-button";
import type { DistanceRuleRow } from "@/lib/queries/distance-rules";
import { setDistanceRuleStatus } from "./actions";

/** Fixed-mileage roster on the shared TanStack + shadcn table shell */
export function DistanceRulesTable({
  rules,
  canWrite,
  empty
}: {
  rules: DistanceRuleRow[];
  /** Convenience only - the actions re-check permissions server-side */
  canWrite: boolean;
  empty: string;
}) {
  // Stable identity across client re-renders: a fresh array per render churns
  // TanStack's sizing sync (the freeze family)
  const columns = React.useMemo<ColumnDef<DistanceRuleRow, unknown>[]>(() => [
    {
      id: "pair",
      header: "地点对",
      size: 200,
      cell: ({ row }) => (
        <span className="mono strong">
          {row.original.from_code} ↔ {row.original.to_code}
        </span>
      )
    },
    {
      id: "names",
      header: "地点名称",
      size: 300,
      meta: { cellClass: "text-muted-foreground" },
      cell: ({ row }) => `${row.original.from_name} · ${row.original.to_name}`
    },
    {
      id: "miles",
      header: "固定里程 (mi)",
      size: 110,
      meta: { headerClass: "num", cellClass: "mono num" },
      cell: ({ row }) => Number(row.original.miles)
    },
    {
      id: "note",
      header: "备注",
      size: 240,
      meta: { cellClass: "text-muted-foreground" },
      cell: ({ row }) => row.original.note || "—"
    },
    {
      id: "status",
      header: "状态",
      size: 84,
      cell: ({ row }) => <StatusPill status={row.original.status} />
    },
    {
      id: "actions",
      header: "操作",
      size: 118,
      enableResizing: false,
      meta: { cellClass: "actions" },
      cell: ({ row }) => {
        const rule = row.original;
        return canWrite ? (
          <>
            <Button variant="outline" size="xs" asChild>
              <Link href={`/dashboard/distance-rules?edit=${rule.id}`}>编辑</Link>
            </Button>
            <form action={setDistanceRuleStatus}>
              <input type="hidden" name="id" value={rule.id} />
              <input
                type="hidden"
                name="status"
                value={rule.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
              />
              <SubmitButton variant="outline" size="xs" pendingLabel="处理中…">
                {rule.status === "ACTIVE" ? "停用" : "启用"}
              </SubmitButton>
            </form>
          </>
        ) : (
          <span className="text-muted-foreground">只读</span>
        );
      }
    }
  ], [canWrite]);

  const table = useRosterTable({
    data: rules,
    columns,
    storageKey: "payops.distance-rules.cols"
  });

  return (
    <RosterTable
      table={table}
      rowClassName={inactiveRowClass}
      empty={empty}
    />
  );
}
