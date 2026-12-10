"use client";

import * as React from "react";
import Link from "next/link";
import { type ColumnDef } from "@tanstack/react-table";

import { StatusPill } from "@/components/badges";
import { Button } from "@/components/ui/button";
import { inactiveRowClass, LG_HIDDEN, RosterTable, useRosterTable } from "@/components/roster-table";
import { SubmitButton } from "@/components/submit-button";
import type { DepartmentRow } from "@/lib/queries/departments";
import { setDepartmentStatus } from "./actions";

/** Department roster on the shared TanStack + shadcn table shell */
export function DepartmentsTable({
  departments,
  canWrite,
  empty
}: {
  departments: DepartmentRow[];
  /** Convenience only - the actions re-check permissions server-side */
  canWrite: boolean;
  empty: string;
}) {
  // Stable identity across client re-renders (the freeze family): rebuilt
  // only when canWrite flips
  const columns = React.useMemo<ColumnDef<DepartmentRow, unknown>[]>(() => [
    {
      id: "code",
      header: "代号",
      size: 110,
      cell: ({ row }) => <span className="mono strong">{row.original.code}</span>
    },
    {
      id: "name",
      header: "名称",
      size: 200,
      cell: ({ row }) => row.original.name
    },
    {
      id: "sort",
      header: "排序",
      size: 64,
      meta: { cellClass: "mono num", headerClass: "num" },
      cell: ({ row }) => row.original.sort_order
    },
    {
      id: "drivers",
      header: "在册司机",
      size: 88,
      meta: { cellClass: "mono num", headerClass: "num" },
      cell: ({ row }) => row.original.driver_count
    },
    {
      id: "trucks",
      header: "在册车辆",
      size: 88,
      meta: { cellClass: "mono num", headerClass: "num" },
      cell: ({ row }) => row.original.truck_count
    },
    {
      id: "accounts",
      header: "授权账号",
      size: 88,
      meta: { cellClass: "mono num", headerClass: "num" },
      cell: ({ row }) => row.original.account_count
    },
    {
      id: "notes",
      header: "备注",
      size: 220,
      meta: { headerClass: LG_HIDDEN, cellClass: `notes-cell ${LG_HIDDEN}` },
      cell: ({ row }) => row.original.notes ?? "—"
    },
    {
      id: "status",
      header: "状态",
      size: 76,
      cell: ({ row }) => <StatusPill status={row.original.status} />
    },
    {
      id: "actions",
      header: "操作",
      size: 118,
      enableResizing: false,
      meta: { cellClass: "actions" },
      cell: ({ row }) => {
        const dept = row.original;
        return canWrite ? (
          <>
            <Button variant="outline" size="xs" asChild>
              <Link href={`/dashboard/departments?edit=${dept.id}`}>编辑</Link>
            </Button>
            <form action={setDepartmentStatus}>
              <input type="hidden" name="id" value={dept.id} />
              <input
                type="hidden"
                name="status"
                value={dept.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"}
              />
              <SubmitButton variant="outline" size="xs" pendingLabel="处理中…">
                {dept.status === "ACTIVE" ? "停用" : "启用"}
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
    data: departments,
    columns,
    storageKey: "payops.departments.cols"
  });

  return (
    <RosterTable
      table={table}
      rowClassName={inactiveRowClass}
      empty={empty}
    />
  );
}