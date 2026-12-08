import type { Metadata } from "next";
import Link from "next/link";
import { CircleSlash, Map as MapIcon, Route, Users, Wallet, Wind } from "lucide-react";

import { LedgerPanel } from "@/components/ledger";
import { PeriodPicker } from "@/components/period-picker";
import { CleanForm } from "@/components/clean-form";
import { FilterSelect } from "@/components/filter-select";
import { CvPanel } from "@/components/stats/cv-panel";
import { EmptyRateBand } from "@/components/stats/empty-rate-band";
import { StateMileagePanel } from "@/components/stats/state-mileage-panel";
import { LoadAllocationPanel } from "@/components/stats/load-allocation-panel";
import { EmptyRunPanel } from "@/components/stats/empty-run-panel";
import { DriverPanel } from "@/components/stats/driver-panel";
import { OperationPanel } from "@/components/stats/operation-panel";
import { TruckPanel } from "@/components/stats/truck-panel";
import { LanePanel } from "@/components/stats/lane-panel";
import { USMap } from "@/components/stats/charts/us-map";
import { DriverPayChart } from "@/components/stats/charts/driver-pay-chart";
import { OperationMilesChart } from "@/components/stats/charts/operation-miles-chart";
import {
  TrendMileageChart,
  TrendPayChart
} from "@/components/stats/charts/trend-charts";
import { requirePermission, getUserDepartmentIds } from "@/lib/permissions";
import { miles as fmtMiles, money, todayIso } from "@/lib/format";
import { firstValue, type SearchParams } from "@/lib/search-params";
import { defaultPeriod, periodLabel, periodOf, shiftPeriod } from "@/lib/period";
import { periodLoadAllocations, stateMileageByPeriod } from "@/lib/queries/stats";
import {
  driverDimensionRows,
  operationDimensionRows,
  truckDimensionRows,
  laneDimensionRows,
  periodDimensionTotals,
  periodTrend,
  tripStateMiles
} from "@/lib/queries/stats-dimensions";
import { statementPeriodTotals } from "@/lib/queries/statements";
import {
  listDepartmentOptions,
  departmentPeriodSummaries
} from "@/lib/queries/departments";

export const metadata: Metadata = { title: "数据统计 · G&G PayOps" };

const arrowClass =
  "grid h-9.5 w-8 shrink-0 place-items-center rounded-md border border-line bg-card font-mono text-base text-route no-underline transition-colors hover:border-route hover:bg-muted/40";

const headLine = "h-px max-w-44 flex-1 bg-gradient-to-r from-transparent via-sky-400/40 to-sky-400/60";
const headLineR = "h-px max-w-44 flex-1 bg-gradient-to-l from-transparent via-sky-400/40 to-sky-400/60";

/**
 * Fleet-wide period statistics as a 大屏驾驶舱 (.cockpit dark scope): KPI
 * strip over a three-column deck - left 空驶构成/里程走势, center the US
 * mileage choropleth with the empty-rate band under it, right 司机工资/
 * 工资走势 - and the numbered 01-06 ledger in equal-height cards below.
 * Read-only rollup off trips/statements (DRAFT edits reflect immediately);
 * pay caliber is pay_amount + fuel_subsidy except the 02 allocation engine.
 */
export default async function StatsPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission("report.read");
  const sp = await searchParams;

  // Scope and department dictionary are independent - fetch together
  const [scopeDeptIds, departments] = await Promise.all([
    getUserDepartmentIds(),
    listDepartmentOptions()
  ]);

  // Department scope: NULL = global (admins); grants narrow every stat below
  const visibleDepartments =
    scopeDeptIds === null ? departments : departments.filter(d => scopeDeptIds.includes(d.id));
  const deptParam = firstValue(sp.dept) ?? "";
  const chosenDept =
    deptParam && visibleDepartments.some(d => d.id === deptParam) ? deptParam : "";
  const effectiveDeptIds =
    scopeDeptIds === null ? (chosenDept ? [chosenDept] : null) : chosenDept ? [chosenDept] : scopeDeptIds;

  const periodParam = (firstValue(sp.period) ?? "").trim();
  const period =
    /^\d{4}-\d{2}-\d{2}$/.test(periodParam) && new Date(periodParam).toString() !== "Invalid Date"
      ? periodOf(periodParam)
      : defaultPeriod();
  const defaultWeek = defaultPeriod();
  const prev = shiftPeriod(period, -1);
  const next = shiftPeriod(period, 1);

  const [
    stateMiles,
    tripStates,
    allocations,
    pickerTotals,
    deptSummaries,
    totals,
    driverRows,
    operationRows,
    truckRows,
    laneRows,
    trend
  ] = await Promise.all([
    stateMileageByPeriod(period, effectiveDeptIds),
    tripStateMiles(period, effectiveDeptIds),
    periodLoadAllocations(period, effectiveDeptIds),
    statementPeriodTotals(null, effectiveDeptIds),
    visibleDepartments.length > 1
      ? departmentPeriodSummaries(period, effectiveDeptIds)
      : Promise.resolve([]),
    periodDimensionTotals(period, effectiveDeptIds),
    driverDimensionRows(period, effectiveDeptIds),
    operationDimensionRows(period, effectiveDeptIds),
    truckDimensionRows(period, effectiveDeptIds),
    laneDimensionRows(period, effectiveDeptIds),
    periodTrend(period, effectiveDeptIds)
  ]);

  // Deck summaries
  const opLoaded = operationRows.reduce((acc, r) => acc + Number(r.loadedMiles), 0);
  const opEmpty =
    operationRows.reduce((acc, r) => acc + Number(r.miles), 0) - opLoaded;
  const tripStatesTotal = tripStates.reduce((acc, r) => acc + Number(r.miles), 0);
  const topPay = driverRows[0] ? Number(driverRows[0].pay) : 0;
  const trendFirst = trend[0];
  const trendLast = trend[trend.length - 1];
  const emptyRate =
    Number(totals.miles) > 0 ? (Number(totals.emptyMiles) / Number(totals.miles)) * 100 : null;
  const pooled = allocations.emptyRows.filter(r => r.status === "已摊入").length;
  const kpiBorder = "border-l first:border-l-0 [border-color:rgb(96_165_250/0.12)]";

  return (
    <section className="cockpit">
      {/* 顶栏：左（周期控制）· 中（标题）· 右（部门与链接） */}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-1">
        <div className="flex items-center gap-2">
          <Link href={`/dashboard/stats?period=${prev.start}${chosenDept ? `&dept=${chosenDept}` : ""}`} aria-label="上一周期" className={arrowClass}>‹</Link>
          <PeriodPicker
            selectedStart={period.start}
            selectedLabel={periodLabel(period)}
            todayIso={todayIso()}
            totals={pickerTotals}
            hrefBase={`/dashboard/stats${chosenDept ? `?dept=${chosenDept}` : ""}`}
          />
          <Link href={`/dashboard/stats?period=${next.start}${chosenDept ? `&dept=${chosenDept}` : ""}`} aria-label="下一周期" className={arrowClass}>›</Link>
        </div>
        <div className="order-first flex w-full items-center gap-4 xl:order-none xl:w-auto xl:flex-1 xl:justify-center xl:px-6">
          <span className={headLine} aria-hidden="true" />
          <div className="text-center">
            <h1 className="text-lg font-semibold tracking-[0.32em] text-[#eaf5ff] [text-shadow:0_0_22px_rgb(56_189_248/35%)]">
              数据统计 · 驾驶舱
            </h1>
            <p className="mt-0.5 font-mono text-[11px] tracking-[0.18em] text-[#b7cee6]">
              {periodLabel(period)} · {chosenDept ? visibleDepartments.find(d => d.id === chosenDept)?.code : "全部部门"} · 草稿实时
            </p>
          </div>
          <span className={headLineR} aria-hidden="true" />
        </div>
        <div className="flex items-center gap-3">
          {visibleDepartments.length > 1 && (
            <CleanForm className="contents" action="/dashboard/stats">
              {/* Switching department keeps the shown period */}
              <input type="hidden" name="period" value={period.start} />
              <FilterSelect
                name="dept"
                options={[
                  { value: "", label: "全部部门" },
                  ...visibleDepartments.map(d => ({ value: d.id, label: d.code }))
                ]}
                selected={chosenDept ? [chosenDept] : []}
                placeholder="全部部门"
                aria-label="按部门筛选"
              />
            </CleanForm>
          )}
          <div className="flex flex-col items-end gap-0.5 text-xs">
            {period.start !== defaultWeek.start && (
              <Link href={`/dashboard/stats?period=${defaultWeek.start}${chosenDept ? `&dept=${chosenDept}` : ""}`}>回到上周</Link>
            )}
            <Link href={`/dashboard/payroll?period=${period.start}${chosenDept ? `&dept=${chosenDept}` : ""}`}>查看工资单</Link>
          </div>
        </div>
      </header>

      {/* KPI 横排 */}
      <div className="cv-panel mt-2 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <div className={`cv-kpi ${kpiBorder}`}>
          <div className="cv-kpi-icon"><Users className="h-4.5 w-4.5" /></div>
          <div className="min-w-0">
            <div className="text-[11px] text-[#b7cee6]">出勤司机</div>
            <div className="cv-kpi-value mt-1">{totals.drivers}<em>人</em></div>
          </div>
        </div>
        <div className={`cv-kpi ${kpiBorder}`}>
          <div className="cv-kpi-icon"><Route className="h-4.5 w-4.5" /></div>
          <div className="min-w-0">
            <div className="text-[11px] text-[#b7cee6]">趟数</div>
            <div className="cv-kpi-value mt-1">{totals.trips}<em>趟</em></div>
            <div className="mt-0.5 font-mono text-[11px] text-[#b7cee6]">{totals.legs} 段 · Base 出发计</div>
          </div>
        </div>
        <div className={`cv-kpi ${kpiBorder}`}>
          <div className="cv-kpi-icon"><MapIcon className="h-4.5 w-4.5" /></div>
          <div className="min-w-0">
            <div className="text-[11px] text-[#b7cee6]">总里程</div>
            <div className="cv-kpi-value mt-1">{fmtMiles(totals.miles)}<em>mi</em></div>
          </div>
        </div>
        <div className={`cv-kpi cv-kpi-hot ${kpiBorder}`}>
          <div className="cv-kpi-icon"><Wind className="h-4.5 w-4.5" /></div>
          <div className="min-w-0">
            <div className="text-[11px] text-[#b7cee6]">空驶里程</div>
            <div className="cv-kpi-value mt-1">{fmtMiles(totals.emptyMiles)}<em>mi</em></div>
            <div className="mt-0.5 font-mono text-[11px] text-[#b7cee6]">
              {emptyRate !== null ? `空驶率 ${emptyRate.toFixed(1)}%` : "无行程"}
            </div>
          </div>
        </div>
        <div className={`cv-kpi ${kpiBorder}`}>
          <div className="cv-kpi-icon"><CircleSlash className="h-4.5 w-4.5" /></div>
          <div className="min-w-0">
            <div className="text-[11px] text-[#b7cee6]">纯空跑趟</div>
            <div className="cv-kpi-value mt-1">{allocations.emptyRows.length}<em>趟</em></div>
            <div className="mt-0.5 font-mono text-[11px] text-[#b7cee6]">
              {pooled > 0 ? `已摊入 ${pooled} 趟` : "无摊入"}
            </div>
          </div>
        </div>
        <div className={`cv-kpi cv-kpi-hot ${kpiBorder}`}>
          <div className="cv-kpi-icon"><Wallet className="h-4.5 w-4.5" /></div>
          <div className="min-w-0">
            <div className="text-[11px] text-[#b7cee6]">本期应付</div>
            <div className="cv-kpi-value mt-1">{money(totals.pay)}</div>
            <div className="mt-0.5 font-mono text-[11px] text-[#b7cee6]">工资 + 燃油补助</div>
          </div>
        </div>
      </div>

      {/* 仪表三列：左（构成/里程走势）· 中（美国地图+空驶带）· 右（司机/工资走势） */}
      <div className="mt-3 grid gap-3 xl:grid-cols-12">
        <div className="flex flex-col gap-3 xl:col-span-3">
          <CvPanel
            title="空驶构成 · 按操作"
            note={operationRows.length > 0 ? `载货 ${fmtMiles(opLoaded.toString())} mi · 空驶 ${fmtMiles(opEmpty.toString())} mi` : "本周期无行程"}
          >
            <div className="h-52">
              {operationRows.length > 0 ? (
                <OperationMilesChart
                  data={operationRows.map(r => ({
                    name: r.label && r.label !== r.code ? `${r.code} ${r.label}` : r.code,
                    loadedMiles: Number(r.loadedMiles),
                    emptyMiles: Number(r.miles) - Number(r.loadedMiles)
                  }))}
                />
              ) : (
                <div className="grid h-full place-items-center text-sm text-muted-foreground">本周期没有行程。</div>
              )}
            </div>
          </CvPanel>
          <CvPanel
            title="里程走势 · 近 8 周期"
            note={trendFirst && trendLast ? `${trendFirst.start} ~ ${trendLast.start}` : ""}
          >
            <div className="h-52">
              <TrendMileageChart points={trend} />
            </div>
          </CvPanel>
        </div>

        <div className="flex flex-col gap-3 xl:col-span-6">
          <CvPanel
            className="h-[26rem]"
            title="里程分布 · 美国"
            note={
              tripStates.length > 0
                ? `${tripStates.length} 州 · 合计 ${fmtMiles(tripStatesTotal.toString())} mi · 按行程起终点均摊`
                : "本周期无可归属州的行程"
            }
          >
            {tripStates.length > 0 ? (
              <USMap data={tripStates.map(r => ({ state: r.state, miles: Number(r.miles) }))} className="h-full" />
            ) : (
              <div className="grid h-full place-items-center px-6 text-center text-sm text-muted-foreground">
                本周期行程的起终点都没有登记州码（在「位置管理」补齐州码后按行程统计）。
              </div>
            )}
          </CvPanel>
          <div className="cv-panel">
            <EmptyRateBand totals={totals} allocations={allocations} trend={trend} />
          </div>
        </div>

        <div className="flex flex-col gap-3 xl:col-span-3">
          <CvPanel
            title="司机工资 Top"
            note={driverRows.length > 0 ? `${driverRows.length} 人 · 最高 ${money(topPay.toString())}` : "本周期无行程"}
          >
            <div className="h-52">
              {driverRows.length > 0 ? (
                <DriverPayChart data={driverRows.map(r => ({ name: r.driverName, pay: Number(r.pay) }))} />
              ) : (
                <div className="grid h-full place-items-center text-sm text-muted-foreground">本周期没有行程。</div>
              )}
            </div>
          </CvPanel>
          <CvPanel title="工资走势 · 近 8 周期" note="工资 + 燃油补助">
            <div className="h-52">
              <TrendPayChart points={trend} />
            </div>
          </CvPanel>
        </div>
      </div>

      {/* ============ 台账区：01-06 对数与导出引用 ============ */}
      <h2 className="zone-head">核对台账 · 01–06</h2>
      <div className="grid gap-3 xl:grid-cols-12">
        {deptSummaries.length > 0 && (
          <div className="xl:col-span-12">
            <LedgerPanel
              label={
                <>
                  部门总览
                  <b>{periodLabel(period)}</b>
                </>
              }
            >
              <table className="roster">
                <thead>
                  <tr>
                    <th>部门</th>
                    <th className="num">在册司机</th>
                    <th className="num">出勤司机</th>
                    <th className="num">行程段数</th>
                    <th className="num">里程</th>
                    <th className="num">工资合计</th>
                  </tr>
                </thead>
                <tbody>
                  {deptSummaries.map(dep => (
                    <tr key={dep.id}>
                      <td className="mono strong">{dep.code}</td>
                      <td className="mono num">{dep.driver_count}</td>
                      <td className="mono num">{dep.trip_drivers}</td>
                      <td className="mono num">{dep.legs}</td>
                      <td className="mono num">{fmtMiles(dep.miles)}</td>
                      <td className="mono num strong">{money(dep.pay)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </LedgerPanel>
          </div>
        )}
        <div className="xl:col-span-12">
          <LoadAllocationPanel allocations={allocations} fixed />
        </div>
        <div className="xl:col-span-6">
          <DriverPanel rows={driverRows} fixed />
        </div>
        <div className="xl:col-span-6">
          <OperationPanel rows={operationRows} fixed />
        </div>
        <div className="xl:col-span-6">
          <TruckPanel rows={truckRows} fixed />
        </div>
        <div className="xl:col-span-6">
          <LanePanel rows={laneRows} fixed />
        </div>
        <div className="xl:col-span-6">
          <EmptyRunPanel allocations={allocations} fixed />
        </div>
        <div className="xl:col-span-6">
          <StateMileagePanel stateMiles={stateMiles} fixed />
        </div>
      </div>
    </section>
  );
}
