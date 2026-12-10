import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { LedgerPanel } from "@/components/ledger";
import { PeriodPicker } from "@/components/period-picker";
import { CleanForm } from "@/components/clean-form";
import { requirePermission, getLinkedDriverId, getUserPermissions, getUserDepartmentIds } from "@/lib/permissions";
import { todayIso } from "@/lib/format";
import { miles as fmtMiles, money } from "@/lib/format";
import { firstValue, type SearchParams } from "@/lib/search-params";
import { defaultPeriod, periodLabel, periodOf, shiftPeriod } from "@/lib/period";
import type { StatementStatus } from "@/lib/labels";
import {
  listStatements,
  statementPeriodTotals,
  mergedPeriodStatements
} from "@/lib/queries/statements";
import { activeDriverOptions } from "@/lib/queries/drivers";
import { activeTruckOptions } from "@/lib/queries/trucks";
import { listDepartmentOptions } from "@/lib/queries/departments";
import { FilterSelect } from "@/components/filter-select";
import { ListPager, parsePageParam } from "@/components/list-pager";
import { StatementsTable } from "./statements-table";
import { StatementCards } from "./statement-cards";

export const metadata: Metadata = { title: "工资单 · G&G PayOps" };

const ARCHIVE_PAGE_SIZE = 20;

const STATUS_TABS = [
  { key: "all", label: "全部" },
  { key: "DRAFT", label: "草稿" },
  { key: "VERIFIED", label: "核对" }
] as const;

const arrowClass =
  "grid h-11 w-11 shrink-0 place-items-center rounded-md border border-line bg-card font-mono text-base text-route no-underline transition-colors hover:border-route hover:bg-muted/40 md:h-9.5 md:w-8";

function statusFromTab(tab: string | undefined): StatementStatus | "all" {
  return STATUS_TABS.some(t => t.key === tab && t.key !== "all") ? (tab as StatementStatus) : "all";
}

export default async function PayrollPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission("payroll.read");
  const sp = await searchParams;

  // Driver-linked accounts see only their own sheets; write powers come from
  // live permissions (button hiding is convenience, actions re-check);
  // scope/permission/dictionary lookups are independent - fetch together
  const [scopedDriverId, permissions, scopeDeptIds, departments] = await Promise.all([
    getLinkedDriverId(),
    getUserPermissions(),
    getUserDepartmentIds(),
    listDepartmentOptions()
  ]);
  const scoped = scopedDriverId !== null;
  const canVerify = permissions.has("payroll.write");
  const canConfirm = permissions.has("payroll.confirm");

  // Department scope: NULL = global (admins); grants narrow every query below.
  // Driver-linked accounts skip the department filter - their single-driver
  // scope is already strictly narrower and must stay complete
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
  const showDepartment = !scoped && (scopeDeptIds === null || visibleDepartments.length > 1);
  const deptOptions = [
    { value: "", label: "全部部门" },
    ...visibleDepartments.map(d => ({ value: d.id, label: d.code }))
  ];

  // Two tabs: the period rollup is the default landing view; the archive
  // (statements across all periods) is the second tab
  const view = firstValue(sp.view) === "all" ? "all" : "period";

  const q = (firstValue(sp.q) ?? "").trim();
  const periodParam = (firstValue(sp.period) ?? "").trim();
  const period = /^\d{4}-\d{2}-\d{2}$/.test(periodParam) ? periodParam : null;

  // The global archive paginates (drivers x weeks grows forever); a single
  // driver's own archive stays whole - the phone cards reuse its rows and
  // one driver's history stays small
  const page = parsePageParam(firstValue(sp.page));
  const paginatedArchive = view === "all" && !scopedDriverId;

  const baseParams = new URLSearchParams();
  if (view === "all") baseParams.set("view", "all");
  if (q) baseParams.set("q", q);
  if (chosenDept) baseParams.set("dept", chosenDept);

  // Landing period = the week that just closed (same default as entry)
  const defaultWeek = defaultPeriod();
  const shownPeriod = view === "period" ? periodOf(period ?? defaultWeek.start) : null;

  const filterParams = new URLSearchParams(baseParams);
  if (period) filterParams.set("period", period);

  // Period mode: the period rollup (statements, DRAFT numbers live);
  // Archive mode: statements across all periods
  // Driver-linked phones render the archive as period cards (StatementCards):
  // fetched unfiltered for that one driver, on every scoped view since the
  // phone UI has no tabs - the md+ rollup below stays as is
  const cardArchive =
    scopedDriverId && view !== "all"
      ? listStatements({ period: null, status: "all", q: "", driverId: scopedDriverId })
      : Promise.resolve(null);
  const [merged, archive, pickerTotals, drivers, trucks, cards] = await Promise.all([
    shownPeriod
      ? mergedPeriodStatements(shownPeriod, scopedDriverId, effectiveDeptIds)
      : Promise.resolve(null),
    view === "all"
      ? listStatements({
          period: null,
          status: statusFromTab(firstValue(sp.status)),
          q,
          driverId: scopedDriverId,
          departmentIds: effectiveDeptIds,
          ...(paginatedArchive ? { page, pageSize: ARCHIVE_PAGE_SIZE } : {})
        })
      : Promise.resolve(null),
    statementPeriodTotals(scopedDriverId, effectiveDeptIds),
    // Copy-dialog pickers, shared by both table views
    activeDriverOptions(effectiveDeptIds),
    activeTruckOptions(effectiveDeptIds),
    cardArchive
  ]);
  // view=all already holds the full archive; the cards reuse it
  const cardRows = scoped
    ? (view === "all" ? archive?.rows ?? [] : cards?.rows ?? [])
    : null;

  const statusFilter = view === "all" ? statusFromTab(firstValue(sp.status)) : "all";
  const counts = archive?.counts ?? { total: 0, draft: 0, verified: 0 };
  // Each view always has its dataset by construction (period -> merged,
  // archive -> archive); these locals keep the JSX free of non-null assertions
  const mergedRows = merged ?? [];
  const archiveRows = archive?.rows ?? [];

  // The archive's pager drives off the unpaginated counts (tabs match the
  // full filter, not the page); the label follows suit - a filtered page of
  // 20 must not read as "20 张"
  const archiveTotalPages = Math.max(1, Math.ceil(counts.total / ARCHIVE_PAGE_SIZE));

  /** Archive view params + a page number (mirrors baseParams + status/q/dept) */
  function archiveQueryWith(over: { page?: number } = {}) {
    const params = new URLSearchParams(baseParams);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (period) params.set("period", period);
    const pageNo = over.page ?? 1;
    if (pageNo > 1) params.set("page", String(pageNo));
    return params;
  }

  // Statement deletes can empty the last archive page; fall back to page 1
  if (paginatedArchive && archiveRows.length === 0 && page > 1) {
    redirect(`/dashboard/payroll?${archiveQueryWith().toString()}`);
  }

  const tabCount = (key: string) =>
    key === "all" ? counts.total : key === "DRAFT" ? counts.draft : counts.verified;

  // Period-mode aggregates, straight off the merged rows (what you see is what exports)
  const idleDrivers = merged?.filter(r => r.status === null).length ?? 0;
  const totals = (merged ?? []).reduce(
    (acc, r) => ({
      drivers: acc.drivers + (r.leg_count > 0 ? 1 : 0),
      legs: acc.legs + r.leg_count,
      miles: acc.miles + Number(r.total_miles),
      pay: acc.pay + Number(r.total_pay),
      subsidy: acc.subsidy + Number(r.total_fuel_subsidy),
      otherSubsidy:
        acc.otherSubsidy +
        Number(r.total_weekend_subsidy) +
        Number(r.total_unload_subsidy) +
        Number(r.total_attendance_subsidy),
      fees: acc.fees + Number(r.total_custom_fees)
    }),
    { drivers: 0, legs: 0, miles: 0, pay: 0, subsidy: 0, otherSubsidy: 0, fees: 0 }
  );

  return (
    <>
      <PageHeader
        title="工资单"
        description={
          view === "period" && shownPeriod
            ? `${periodLabel(shownPeriod)} 的汇总：录入行程自动生成草稿工资单，数字实时跟随行程；「核对」只标记已检查（数字仍实时），「司机确认」后金额冻结留档；确认后的行程改动只在详情页标红。`
            : "所有周期的工资单档案；行程汇总在「按周期」页签。"
        }
        actions={
          <div className="flex items-center gap-2">
            {view === "period" && shownPeriod && (
              <>
                <Button asChild>
                  <Link href={`/dashboard/payroll/export?period=${shownPeriod.start}${chosenDept ? `&dept=${chosenDept}` : ""}`}>
                    导出工资表
                  </Link>
                </Button>
                {!scoped && (
                  <Button variant="outline" asChild>
                    <Link href={`/dashboard/fuel-export?period=${shownPeriod.start}${chosenDept ? `&dept=${chosenDept}` : ""}`}>
                      导出加油
                    </Link>
                  </Button>
                )}
              </>
            )}
            <Button variant="outline" asChild>
              <Link href="/dashboard/trips">行程台账</Link>
            </Button>
          </div>
        }
      />

      {/* Driver-linked phones: the archive as period cards (the component
          self-hides on md+; everything below keeps serving desktop) */}
      {scoped && cardRows && (
        <StatementCards
          statements={cardRows}
          canConfirm={canConfirm}
          empty="还没有工资单。录入行程后会自动生成草稿。"
        />
      )}

      <div className={scoped ? "hidden md:block" : undefined}>
      {/* View tabs: the period rollup is the landing view (trips live there);
          the archive is the second tab */}
      <div className="mb-3">
        <nav className="tabs" aria-label="视图切换">
          <Link
            href={`/dashboard/payroll${period ? `?period=${period}` : ""}${chosenDept ? `${period ? "&" : "?"}dept=${chosenDept}` : ""}`}
            {...(view === "period" ? { "aria-current": "page" as const } : {})}
          >
            按周期
          </Link>
          <Link
            href={`/dashboard/payroll?view=all${chosenDept ? `&dept=${chosenDept}` : ""}`}
            {...(view === "all" ? { "aria-current": "page" as const } : {})}
          >
            全部周期
          </Link>
        </nav>
      </div>

      {view === "period" && shownPeriod ? (
        /* ---------- Period mode: one period's full rollup ---------- */
        <section aria-label="周期汇总">
          <div className="trip-filter">
            <div className="flex items-center gap-2">
              <Link href={`/dashboard/payroll?period=${shiftPeriod(shownPeriod, -1).start}${chosenDept ? `&dept=${chosenDept}` : ""}`} aria-label="上一周期" className={arrowClass}>‹</Link>
              <PeriodPicker
                selectedStart={shownPeriod.start}
                selectedLabel={periodLabel(shownPeriod)}
                todayIso={todayIso()}
                totals={pickerTotals}
                hrefBase={`/dashboard/payroll${chosenDept ? `?dept=${chosenDept}` : ""}`}
              />
              <Link href={`/dashboard/payroll?period=${shiftPeriod(shownPeriod, 1).start}${chosenDept ? `&dept=${chosenDept}` : ""}`} aria-label="下一周期" className={arrowClass}>›</Link>
              {showDepartment && visibleDepartments.length > 1 && (
                <CleanForm className="contents" action="/dashboard/payroll">
                  {/* Switching department keeps the shown period (view defaults to period) */}
                  <input type="hidden" name="period" value={shownPeriod.start} />
                  <FilterSelect
                    name="dept"
                    options={deptOptions}
                    selected={chosenDept ? [chosenDept] : []}
                    placeholder="全部部门"
                    aria-label="按部门筛选"
                  />
                </CleanForm>
              )}
            </div>
            <div className="filter-actions">
              {shownPeriod.start !== defaultWeek.start && (
                <Link href={`/dashboard/payroll?period=${defaultWeek.start}${chosenDept ? `&dept=${chosenDept}` : ""}`}>回到上周</Link>
              )}
              <Link href={`/dashboard/payroll?view=all${chosenDept ? `&dept=${chosenDept}` : ""}`}>全部周期档案</Link>
            </div>
          </div>

          <section className="gauge" aria-label="本周期读数">
            <header className="gauge-head">
              <span className="gauge-title">本周期读数</span>
              <span className="gauge-range">{periodLabel(shownPeriod)} · 周六 ~ 周五 · 草稿实时 / 核对冻结 / 司机确认</span>
            </header>
            <div className="gauge-ticks" aria-hidden="true" />
            <div className="gauge-grid">
              <div className="gauge-cell">
                <span className="gauge-label">出勤人数</span>
                <strong className="gauge-value">{totals.drivers}<em>人</em></strong>
                <span className="gauge-sub">本周期有行程记录</span>
              </div>
              <div className="gauge-cell">
                <span className="gauge-label">行程</span>
                <strong className="gauge-value">{totals.legs}<em>段</em></strong>
                <span className="gauge-sub">工资单上的段数</span>
              </div>
              <div className="gauge-cell">
                <span className="gauge-label">总里程</span>
                <strong className="gauge-value">{fmtMiles(totals.miles.toString())}<em>mi</em></strong>
                <span className="gauge-sub">周期累计</span>
              </div>
              <div className="gauge-cell gauge-hot">
                <span className="gauge-label">本期应付</span>
                <strong className="gauge-value">
                  {money((totals.pay + totals.subsidy + totals.otherSubsidy + totals.fees).toString())}
                </strong>
                <span className="gauge-sub">
                  {totals.subsidy > 0 || totals.otherSubsidy > 0 || totals.fees > 0
                    ? `工资 ${money(totals.pay.toString())}${totals.subsidy > 0 ? ` + 燃油补助 ${money(totals.subsidy.toString())}` : ""}${
                        totals.otherSubsidy > 0 ? ` + 其他补助 ${money(totals.otherSubsidy.toString())}` : ""
                      }${totals.fees > 0 ? ` + 费用 ${money(totals.fees.toString())}` : ""}`
                    : "与导出一致"}
                </span>
              </div>
            </div>
          </section>

          <LedgerPanel label={<>汇总矩阵<b>{totals.drivers} 人出勤 · {idleDrivers} 人无行程</b></>}>
            <StatementsTable
              statements={mergedRows}
              drivers={drivers}
              trucks={trucks}
              canVerify={canVerify}
              canConfirm={canConfirm}
              canCopy={canVerify && !scoped}
              showDepartment={showDepartment}
              dept={chosenDept}
              empty="本周期还没有司机有行程；先去录入行程。"
            />
          </LedgerPanel>
        </section>
      ) : (
        /* ---------- Archive mode: statements across all periods ---------- */
        <section aria-label="工资单档案">
          <div className="toolbar">
            <nav className="tabs" aria-label="按状态筛选">
              {STATUS_TABS.map(tab => {
                const params = new URLSearchParams(filterParams);
                if (tab.key === "all") params.delete("status");
                else params.set("status", tab.key);
                const active = statusFilter === tab.key;
                return (
                  <Link
                    key={tab.key}
                    href={`/dashboard/payroll${params.toString() ? `?${params.toString()}` : ""}`}
                    {...(active ? { "aria-current": "page" as const } : {})}
                  >
                    {tab.label}<b>{tabCount(tab.key)}</b>
                  </Link>
                );
              })}
            </nav>
            <CleanForm className="search" action="/dashboard/payroll">
              {/* This form only exists in the archive view; keep view=all on submit */}
              <input type="hidden" name="view" value="all" />
              <input type="search" name="q" defaultValue={q} placeholder="搜索司机姓名" aria-label="搜索工资单" />
              {showDepartment && visibleDepartments.length > 1 && (
                <FilterSelect
                  name="dept"
                  options={deptOptions}
                  selected={chosenDept ? [chosenDept] : []}
                  placeholder="全部部门"
                  aria-label="按部门筛选"
                />
              )}
              <button type="submit">搜索</button>
            </CleanForm>
          </div>

          <LedgerPanel label={<>工资单档案<b>{counts.total} 张</b></>}>
            <StatementsTable
              statements={archiveRows}
              drivers={drivers}
              trucks={trucks}
              canVerify={canVerify}
              canConfirm={canConfirm}
              canCopy={canVerify && !scoped}
              showDepartment={showDepartment}
              dept={chosenDept}
              empty={
                q || statusFilter !== "all"
                  ? "没有符合条件的工资单。换个筛选条件看看。"
                  : "还没有工资单。录入行程后会自动生成草稿。"
              }
            />
          </LedgerPanel>
          {paginatedArchive && (
            <div className="table-foot">
              <div className="foot-left">
                <span>
                  共 {counts.total} 条
                  {archiveTotalPages > 1 ? ` · 第 ${page}/${archiveTotalPages} 页` : ""}
                </span>
              </div>
              <ListPager
                page={page}
                totalPages={archiveTotalPages}
                href={p => `/dashboard/payroll?${archiveQueryWith({ page: p }).toString()}`}
              />
            </div>
          )}
        </section>
      )}
      </div>
    </>
  );
}
