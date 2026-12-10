"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { type ColumnDef } from "@tanstack/react-table";

import { DriverTypeBadge, OperationBadge, PackageBadge, RoutePair } from "@/components/badges";
import { SelectAll } from "@/components/select-all";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { LG_HIDDEN, RosterTable, useRosterTable } from "@/components/roster-table";
import { miles as fmtMiles, money } from "@/lib/format";
import { submitWithToast } from "@/lib/submit-action";
import type { TripRow } from "@/lib/queries/trips";
import { deleteTrip } from "./actions";
import { type TripEditDictionaries } from "./trip-edit-dialog";

// Lazy chunk: the dialog (ComboboxField + date pickers + map picker) only
// loads when a row's 编辑 is first clicked; the type import stays static
const TripEditDialog = dynamic(() =>
  import("./trip-edit-dialog").then(m => ({ default: m.TripEditDialog }))
);


/** Trip ledger on the shared TanStack + shadcn table shell */
export function TripsTable({
  trips,
  returnTo,
  /** When set, each row gets an edit button opening the local dialog */
  edit,
  /** Render the 部门 column (admin / multi-department accounts) */
  showDepartment = false,
  empty
}: {
  trips: TripRow[];
  /** Serialized filter + page params for post-action redirects */
  returnTo: string;
  edit?: TripEditDictionaries;
  showDepartment?: boolean;
  empty: string;
}) {
  // Local open state: clicking 编辑 opens instantly with the row's own data,
  // no navigation and no URL change
  const [editing, setEditing] = React.useState<TripRow | null>(null);

  // Stable identities: a fresh array per render churns TanStack's sizing sync
  const columns = React.useMemo<ColumnDef<TripRow, unknown>[]>(() => [
    {
      id: "select",
      header: () => (trips.length > 0 ? <SelectAll /> : null),
      size: 36,
      enableResizing: false,
      meta: { headerClass: "check-cell", cellClass: "check-cell" },
      cell: ({ row }) => (
        <input
          type="checkbox"
          className="row-check"
          name="selected"
          value={row.original.id}
          aria-label={`选择 ${row.original.driver_name ?? ""} ${row.original.trip_date} 的行程`}
        />
      )
    },
    {
      id: "date",
      header: "日期",
      size: 104,
      meta: { cellClass: "mono" },
      cell: ({ row }) => row.original.trip_date
    },
    {
      id: "driver",
      header: "司机 / 车主",
      size: 150,
      cell: ({ row }) => (
        <>
          <span className="strong">{row.original.driver_name ?? "—"}</span>
          <DriverTypeBadge type={row.original.driver_type} />
        </>
      )
    },
    {
      id: "truck",
      header: "车号",
      size: 88,
      meta: { cellClass: "mono" },
      cell: ({ row }) => row.original.truck_code ?? "—"
    },
    ...(showDepartment
      ? [
          {
            id: "department",
            header: "部门",
            size: 64,
            meta: { cellClass: "mono" },
            cell: ({ row }: { row: { original: TripRow } }) =>
              row.original.department_code ?? "—"
          } satisfies ColumnDef<TripRow, unknown>
        ]
      : []),
    {
      id: "operation",
      header: "操作",
      size: 96,
      cell: ({ row }) => <OperationBadge operation={row.original.operation} />
    },
    {
      id: "load",
      header: "Load#",
      size: 110,
      meta: { cellClass: "mono" },
      cell: ({ row }) => row.original.load_no || "—"
    },
    {
      id: "route",
      header: "起点 → 终点",
      size: 190,
      meta: { cellClass: "mono" },
      cell: ({ row }) => (
        <RoutePair from={row.original.from_code} to={row.original.to_code} />
      )
    },
    {
      id: "miles",
      header: "Miles",
      size: 80,
      meta: { headerClass: "num", cellClass: "num" },
      cell: ({ row }) => fmtMiles(row.original.miles)
    },
    {
      id: "pay",
      header: "本趟工资",
      size: 104,
      meta: { headerClass: "num", cellClass: "num" },
      cell: ({ row }) => (
        <>
          {money(row.original.pay_amount)}
          {row.original.package_id && (
            <>
              {" "}
              <PackageBadge note={row.original.package_note} />
            </>
          )}
        </>
      )
    },
    {
      id: "notes",
      header: "备注",
      size: 180,
      meta: { headerClass: LG_HIDDEN, cellClass: `notes-cell ${LG_HIDDEN}` },
      cell: ({ row }) => row.original.notes ?? "—"
    },
    {
      id: "actions",
      header: "操作",
      size: 118,
      enableResizing: false,
      meta: { cellClass: "actions" },
      cell: ({ row }) =>
        edit && !row.original.locked ? (
          <>
            <Button type="button" variant="outline" size="xs" onClick={() => setEditing(row.original)}>
              编辑
            </Button>
            <ConfirmAction
              danger
              title="删除这条行程？"
              description="删除后该行程将从台账与工资单中移除，不可恢复。"
              confirmLabel="删除"
              pendingLabel="删除中…"
              trigger={props => (
                <Button
                  {...props}
                  variant="outline"
                  size="xs"
                  className="text-destructive hover:text-destructive"
                >
                  删除
                </Button>
              )}
              onConfirm={() => {
                const fd = new FormData();
                fd.set("id", row.original.id);
                fd.set("return_to", returnTo);
                return submitWithToast(fd, deleteTrip, {
                  success: "行程已删除",
                  failure: "删除失败，请重试"
                });
              }}
            />
          </>
        ) : row.original.locked ? (
          // Frozen inside a driver-confirmed snapshot - the only door back
          // to editable is reopening that statement on the payroll side
          <span className="text-muted-foreground">已确认只读</span>
        ) : (
          <span className="text-muted-foreground">只读</span>
        )
    }
  ], [edit, returnTo, showDepartment, trips]); // identities stable across client re-renders (server payload)

  const table = useRosterTable({
    data: trips,
    columns,
    storageKey: "payops.trips.cols"
  });

  return (
    <>
      <RosterTable table={table} empty={empty} />
      {edit && (
        <TripEditDialog
          trip={editing}
          dictionaries={edit}
          onClose={() => setEditing(null)}
          returnTo={returnTo}
        />
      )}
    </>
  );
}
