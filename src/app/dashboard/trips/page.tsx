import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { FlashToast } from "@/components/flash-toast";
import { FormError } from "@/components/form-fields";
import { LedgerPanel } from "@/components/ledger";
import { ComboboxField } from "@/components/combobox-field";
import { AutoSubmitDateField } from "@/components/auto-submit";
import { FilterSelect } from "@/components/filter-select";
import { BatchDeleteTrips } from "@/components/batch-delete";
import { CleanForm } from "@/components/clean-form";
import { requirePermission, getLinkedDriverId, getUserPermissions, getUserDepartmentIds } from "@/lib/permissions";
import { allValues, dateParam, firstValue, type SearchParams } from "@/lib/search-params";
import { type OperationType } from "@/lib/labels";
import { listOperationTypes } from "@/lib/queries/operations";
import { listTrips } from "@/lib/queries/trips";
import { activeDriverOptions } from "@/lib/queries/drivers";
import { listDepartmentOptions } from "@/lib/queries/departments";
import { activeLocationOptions, type LocationOption } from "@/lib/queries/locations";
import { loadWageRules } from "@/lib/queries/wage-rules";
import type { WageRulesIndex } from "@/lib/wage";
import { ListPager, parsePageParam } from "@/components/list-pager";
import { TripsTable } from "./trips-table";

export const metadata: Metadata = { title: "行程台账 · G&G PayOps" };

const PAGE_SIZE = 20;

/** Read-only fallback: no edit dialog will ever read this index */
const EMPTY_WAGE_RULES: WageRulesIndex = { byKey: {}, default: null };

export default async function TripsPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission("trip.read");
  const sp = await searchParams;
  // The period rollup moved to the payroll page; old links keep working
  const view = firstValue(sp.view);
  if (view === "period") {
    const p = dateParam(firstValue(sp.period));
    redirect(`/dashboard/payroll${p ? `?period=${p}` : ""}`);
  }
  return <AllTripsView sp={sp} />;
}

/* ---------------------------------------------------------------------------
   行程台账（平铺：筛选 / 分页 / 批量删除；周期汇总在工资单页）
   ------------------------------------------------------------------------- */
async function AllTripsView({ sp }: { sp: SearchParams }) {
  const q = (firstValue(sp.q) ?? "").trim();
  const dateFrom = dateParam(firstValue(sp.from));
  const dateTo = dateParam(firstValue(sp.to));
  const page = parsePageParam(firstValue(sp.page));
  const saved = firstValue(sp.saved) === "1";
  // Batch-delete refusal (frozen legs inside a driver-confirmed snapshot)
  const legLocked = firstValue(sp.error) === "leg_locked";

  // Driver-linked accounts are pinned to their own legs (URL params ignored);
  // they also lack the entry powers, so edit/delete/batch stay hidden.
  // Scope/permission/dictionary lookups are independent - fetch together
  const [scopedDriverId, permissions, scopeDeptIds, departments, operations] = await Promise.all([
    getLinkedDriverId(),
    getUserPermissions(),
    getUserDepartmentIds(),
    listDepartmentOptions(),
    listOperationTypes()
  ]);
  const canWrite = permissions.has("trip.write");

  // Department scope: NULL = global (admins); grants narrow everything below.
  // Driver-linked accounts skip the department filter entirely - their single
  // driver scope is already strictly narrower and must stay complete
  const visibleDepartments =
    scopeDeptIds === null ? departments : departments.filter(d => scopeDeptIds.includes(d.id));
  const deptParam = firstValue(sp.dept) ?? "";
  const chosenDept =
    deptParam && visibleDepartments.some(d => d.id === deptParam) ? deptParam : "";
  const effectiveDeptIds = scopedDriverId
    ? null
    : scopeDeptIds === null
      ? chosenDept
        ? [chosenDept]
        : null
      : chosenDept
        ? [chosenDept]
        : scopeDeptIds;

  // Sanitize driver ids from the URL (bigint identities are digits only);
  // doing this locally lets all three queries start in parallel
  const selectedIds = scopedDriverId
    ? [scopedDriverId]
    : allValues(sp.driver).filter(id => /^\d+$/.test(id));

  // Dictionary-driven filter: any known code validates from the URL (a
  // deactivated one still filters history); the dropdown offers ACTIVE rows
  const knownCodes = new Set(operations.map(o => o.code));
  const operationParam = firstValue(sp.operation);
  const operation =
    operationParam && knownCodes.has(operationParam) ? (operationParam as OperationType) : undefined;
  const hasFilter =
    selectedIds.length > 0 ||
    Boolean(operation) ||
    Boolean(q) ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(chosenDept);
  // Edit-dialog options map off the dictionary already fetched above (a
  // separate ACTIVE-only query used to scan the same table twice per view)
  const operationOptions = operations
    .filter(o => o.status === "ACTIVE")
    .map(o => ({
      code: o.code,
      label: o.label,
      description: o.description,
      requires_load: o.requires_load
    }));

  const [drivers, trips, locations, wageRules] = await Promise.all([
    activeDriverOptions(effectiveDeptIds),
    listTrips({
      ...(selectedIds.length > 0 ? { driverIds: selectedIds } : {}),
      ...(operation ? { operation } : {}),
      ...(q ? { q } : {}),
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
      ...(effectiveDeptIds ? { departmentIds: effectiveDeptIds } : {}),
      page,
      pageSize: PAGE_SIZE
    }),
    // Edit-dialog dictionaries (lazily-imported client dialog); read-only
    // viewers never open it, so the fetches ride the canWrite gate
    canWrite ? activeLocationOptions() : Promise.resolve<LocationOption[]>([]),
    canWrite ? loadWageRules() : Promise.resolve<WageRulesIndex>(EMPTY_WAGE_RULES)
  ]);
  const total = trips.total;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  /** Serialize current filters + a page number into list URL params */
  function queryWith(over: { page?: number } = {}) {
    const params = new URLSearchParams();
    for (const id of selectedIds) params.append("driver", id);
    if (operation) params.set("operation", operation);
    if (q) params.set("q", q);
    if (dateFrom) params.set("from", dateFrom);
    if (dateTo) params.set("to", dateTo);
    if (chosenDept) params.set("dept", chosenDept);
    const pageNo = over.page ?? 1;
    if (pageNo > 1) params.set("page", String(pageNo));
    return params;
  }

  // After deletes the page may overflow (e.g. last page emptied); fall back to page 1
  if (trips.rows.length === 0 && page > 1) {
    redirect(`/dashboard/trips?${queryWith().toString()}`);
  }

  const resetHref = "/dashboard/trips";
  // Trip entry lives on the home page now; keep the current driver filter preselected
  const entryHref = `/dashboard${selectedIds[0] ? `?driver=${selectedIds[0]}` : ""}`;

  return (
    <>
      <PageHeader
        title="行程台账"
        description="全部行程的平铺台账：按司机、操作类型与日期区间筛选核对，可勾选批量删除；周期汇总与工资单在「工资单」页。"
        actions={
          <div className="flex items-center gap-2">
            <Link className="button button-quiet" href="/dashboard/payroll">工资单</Link>
            {canWrite && (
              <Link className="button button-dark" href={entryHref}>录入行程</Link>
            )}
          </div>
        }
      />
      {saved && <FlashToast message="行程已保存" param="saved" />}
      {legLocked && (
        <FormError message="勾选中含司机已确认工资单内的行程（只读），请先在对应工资单「退回编辑」。" />
      )}

      <CleanForm className="trip-filter" action="/dashboard/trips">
        <div className="toolbar">
          <div className="search">
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="搜索司机、车号或地点代码"
              aria-label="搜索行程"
            />
            <button type="submit">搜索</button>
          </div>
          <ComboboxField
            name="operation"
            className="contents"
            triggerClassName="h-9.5 w-40"
            defaultValue={operation ?? ""}
            placeholder="全部操作"
            searchable={false}
            autoSubmit
            aria-label="按操作类型筛选"
            options={operations
              .filter(o => o.status === "ACTIVE")
              .map(o => ({
                value: o.code,
                label: [o.code, o.label !== o.code ? o.label : null, o.description]
                  .filter(Boolean)
                  .join(" · ")
              }))}
          />
          {scopedDriverId ? (
            <span className="inline-flex h-9.5 items-center rounded-md border border-line bg-muted/40 px-3 text-[13px] text-muted-foreground">
              仅显示本人行程
            </span>
          ) : (
            <FilterSelect
              name="driver"
              multiple
              options={drivers.map(d => ({ value: d.id, label: d.full_name }))}
              selected={selectedIds}
              placeholder="全部司机"
              aria-label="按司机筛选"
            />
          )}
          {visibleDepartments.length > 1 ? (
            <FilterSelect
              name="dept"
              options={[
                { value: "", label: "全部部门" },
                ...visibleDepartments.map(d => ({ value: d.id, label: d.code }))
              ]}
              selected={chosenDept ? [chosenDept] : []}
              placeholder="全部部门"
              triggerClassName="filter-select filter-trigger"
              aria-label="按部门筛选"
            />
          ) : scopeDeptIds !== null ? (
            <span className="inline-flex h-9.5 items-center rounded-md border border-line bg-muted/40 px-3 text-[13px] text-muted-foreground">
              本部门（{visibleDepartments[0]?.code ?? "未分配"}）
            </span>
          ) : null}
          <AutoSubmitDateField
            name="from"
            defaultValue={dateFrom ?? ""}
            aria-label="开始日期"
            className="w-36"
            groupClassName="h-9.5"
          />
          <AutoSubmitDateField
            name="to"
            defaultValue={dateTo ?? ""}
            aria-label="结束日期"
            className="w-36"
            groupClassName="h-9.5"
          />
          <div className="filter-actions">
            {hasFilter && <Link href={resetHref}>重置筛选</Link>}
          </div>
        </div>
      </CleanForm>

      <section aria-label="行程台账">
        <LedgerPanel label={<>行程台账<b>{total} 段</b></>}>
          <TripsTable
            trips={trips.rows}
            returnTo={queryWith({ page }).toString()}
            showDepartment={scopeDeptIds === null || visibleDepartments.length > 1}
            edit={canWrite ? { locations, operations: operationOptions, wageRules } : undefined}
            empty={
              hasFilter
                ? "没有符合条件的行程。调整筛选条件，或点右上角「录入行程」前往首页录入。"
                : "还没有行程。点右上角「录入行程」前往首页开始记录。"
            }
          />
        </LedgerPanel>
        <div className="table-foot">
          <div className="foot-left">
            {canWrite && <BatchDeleteTrips returnTo={queryWith({ page }).toString()} />}
            <span>
              共 {total} 条{totalPages > 1 ? ` · 第 ${page}/${totalPages} 页` : ""}
            </span>
          </div>
          {totalPages > 1 && (
            <ListPager
              page={page}
              totalPages={totalPages}
              href={p => `/dashboard/trips?${queryWith({ page: p })}`}
            />
          )}
        </div>
      </section>
    </>
  );
}
