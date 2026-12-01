import ExcelJS from "exceljs";

import { requirePermission, getLinkedDriverId, getUserDepartmentIds } from "@/lib/permissions";
import { DRIVER_TYPE_LABELS } from "@/lib/labels";
import { defaultPeriod, periodLabel, periodOf, type Period } from "@/lib/period";
import { listOperationTypes } from "@/lib/queries/operations";
import { mergedPeriodStatements } from "@/lib/queries/statements";
import { statementCustomFees, type FeeDetailRow } from "@/lib/queries/fees";
import { driverPeriodTrips } from "@/lib/queries/trips";

const FMT_MONEY = '"$"#,##0.00';
const FMT_ONE = "#,##0.0";
// Miles ledger as integers (rounded at write; exports round stored history)
const FMT_MI = "#,##0";
// Detail sheets follow the reference workbook: plain numbers, no $ sign
const FMT_PAY = "#,##0.00";

/** Excel sheet names: <=31 chars, no []:*?/\ ; collide -> numeric suffix */
function sheetName(base: string, used: Set<string>) {
  const clean = base.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "司机";
  let name = clean;
  for (let i = 2; used.has(name); i++) name = `${clean.slice(0, 31 - String(i).length - 1)} ${i}`;
  used.add(name);
  return name;
}

/** "2026-11-07" -> "11/7" for the banner, matching the reference sheet */
function mdOf(iso: string) {
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
}

/** Non-zero-padded "2026-11-7" date cell, the reference sheet's style */
function dateCell(iso: string) {
  return `${iso.slice(0, 4)}-${Number(iso.slice(5, 7))}-${Number(iso.slice(8, 10))}`;
}

const THIN = { style: "thin" as const, color: { argb: "FF000000" } };
const GRID = { top: THIN, left: THIN, bottom: THIN, right: THIN };

/** Driver-column index of the pay amount (1-based, for mergeCells) */
const PAY_COL = 8;

/**
 * Carrier-headed contiguous runs of one package (same id AND date, so a
 * member edited into another day never widens a merge). Returns leg index ->
 * run length; members covered by a run land in the folded set. Mirrors the
 * detail page's planPaySpans so both views merge the same way.
 */
function planPayRuns(
  legs: Array<{
    package_id: string | null;
    package_note: string | null;
    trip_date: string;
    pay_amount: string;
  }>
) {
  const runs = new Map<number, number>();
  const folded = new Set<number>();
  for (let i = 0; i < legs.length; i++) {
    // A member already covered by an earlier run must not open its own run:
    // with 3+ legs in one package it would overlap the carrier's merge and
    // exceljs throws "Cannot merge already merged cells"
    if (folded.has(i)) continue;
    const leg = legs[i];
    if (!leg.package_id || !leg.package_note) continue;
    let k = i + 1;
    while (
      k < legs.length &&
      legs[k].package_id === leg.package_id &&
      legs[k].trip_date === leg.trip_date
    ) k++;
    // Head = the run's money holder, not merely the first in render order: a
    // drag can park a $0 member first, and the merge starts at the head row
    // (same rule as the sheet's planPaySpans; ties keep the first)
    let head = i;
    for (let j = i + 1; j < k; j++) {
      if (Number(legs[j].pay_amount) > Number(legs[head].pay_amount)) head = j;
    }
    runs.set(head, k - head);
    for (let j = head + 1; j < k; j++) folded.add(j);
  }
  return { runs, folded };
}

/** Reference-sheet look: full thin grid, everything centered */
function gridify(row: ExcelJS.Row, bold = false) {
  row.eachCell({ includeEmpty: true }, cell => {
    cell.border = GRID;
    cell.alignment = { horizontal: "center", vertical: "middle" };
    if (bold) cell.font = { bold: true };
  });
}

/**
 * Build one driver's detail sheet in the reference workbook's shape: a single
 * banner row (name + period + truck annotation), a flat bordered grid of legs
 * (date printed once per day), then the fuel-subsidy line, the custom-fee
 * lines and the Total row - both settlement lines land in the Driver column
 * so the column sum equals total payable.
 */
function addDriverSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  driver: Awaited<ReturnType<typeof mergedPeriodStatements>>[number],
  legs: Awaited<ReturnType<typeof driverPeriodTrips>>,
  fees: FeeDetailRow[],
  period: Period,
  opLabels: Map<string, string>
) {
  const otherSubsidy =
    Number(driver.total_weekend_subsidy) +
    Number(driver.total_unload_subsidy) +
    Number(driver.total_attendance_subsidy);
  const sheet = workbook.addWorksheet(name);
  sheet.columns = [
    { width: 12 }, { width: 16 }, { width: 24 }, { width: 10 }, { width: 10 },
    { width: 12 }, { width: 10, style: { numFmt: FMT_MI } },
    { width: 12, style: { numFmt: FMT_PAY } }
  ];

  // Banner like "David Gao 10/31-11/6（521）"; no truck -> no annotation
  const banner = sheet.addRow([
    `${driver.full_name} ${mdOf(period.start)}-${mdOf(period.end)}${driver.trucks ? `（${driver.trucks}）` : ""}`
  ]);
  banner.font = { bold: true, size: 12 };
  banner.alignment = { horizontal: "center" };
  sheet.mergeCells(1, 1, 1, 8);

  const header = sheet.addRow(["Date", "Load#", "Nature", "From", "To", "操作方式", "Miles", "Driver"]);
  gridify(header, true);

  let prevDate = "";
  let totalMiles = 0;
  let totalPay = 0;
  let subsidy = 0;
  const { runs, folded } = planPayRuns(legs);
  for (const [i, leg] of legs.entries()) {
    const row = sheet.addRow([
      leg.trip_date === prevDate ? "" : dateCell(leg.trip_date),
      leg.load_no ?? "",
      `${leg.from_code ?? ""} -> ${leg.to_code ?? ""}`,
      leg.from_code ?? "",
      leg.to_code ?? "",
      leg.operation ? (opLabels.get(leg.operation) ?? leg.operation) : "",
      Math.round(Number(leg.miles)),
      // Folded members' $0 stays blank: the run's carrier cell merges over it
      folded.has(i) ? null : Number(leg.pay_amount)
    ]);
    gridify(row);
    prevDate = leg.trip_date;
    totalMiles += Math.round(Number(leg.miles));
    totalPay += Number(leg.pay_amount);
    subsidy += Number(leg.fuel_subsidy);
  }

  // Merge each package run's Driver cell into one (the carrier amount spans
  // its legs); style every cell in the range so the merged outline stays a
  // full thin grid like the reference sheet
  const firstLegRow = header.number + 1;
  for (const [start, span] of runs) {
    if (span < 2) continue;
    sheet.mergeCells(firstLegRow + start, PAY_COL, firstLegRow + start + span - 1, PAY_COL);
    for (let r = firstLegRow + start; r < firstLegRow + start + span; r++) {
      const cell = sheet.getCell(r, PAY_COL);
      cell.border = GRID;
      cell.alignment = { horizontal: "center", vertical: "middle" };
    }
  }

  // Fuel-subsidy settlement line: owners only (drivers earn none at entry,
  // the $0.00 line was noise under their sheets); label sits under Load#,
  // amount in the Driver column
  if (driver.driver_type === "OWNER") {
    const fuel = sheet.addRow(["", "燃油补助", "", "", "", "", null, Number(subsidy.toFixed(2))]);
    gridify(fuel, true);
  }

  // Version-config subsidies (weekend/unload/attendance) as one settlement
  // line, same Driver-column placement so the column sum stays the payable
  if (otherSubsidy !== 0) {
    const line = sheet.addRow(["", "其他补助", "", "", "", "", null, Number(otherSubsidy.toFixed(2))]);
    gridify(line, true);
  }

  // Custom-fee settlement lines: amount (ADDS to the payout) in the Driver
  // column, label + miles + note under Nature so the money stays explained
  // on the printed sheet
  let feeSum = 0;
  for (const fee of fees) {
    feeSum += fee.amount;
    const feeRow = sheet.addRow([
      "", "",
      `费用 · ${fee.label}${fee.miles > 0 ? ` · ${fee.miles} mi` : ""}${fee.note ? ` · ${fee.note}` : ""}`,
      "", "", "", null, Number(fee.amount.toFixed(2))
    ]);
    gridify(feeRow, true);
  }

  const total = sheet.addRow([
    "Total", "", "", "", "", "",
    totalMiles, Number((totalPay + subsidy + otherSubsidy + feeSum).toFixed(2))
  ]);
  gridify(total, true);
}

/**
 * Payroll workbook for one period (Sat~Fri): a summary sheet (one row per
 * driver, statements winning over live aggregates) plus one detail sheet per
 * attended driver with every leg, day subtotals and week totals.
 */
export async function GET(request: Request) {
  await requirePermission("payroll.read");
  const url = new URL(request.url);
  const param = url.searchParams.get("period");
  const period: Period =
    param && /^\d{4}-\d{2}-\d{2}$/.test(param) ? periodOf(param) : defaultPeriod();

  // Driver-scoped accounts export only their own sheet, never the fleet's;
  // department-scoped accounts export only their granted departments (an
  // optional ?dept= from the payroll page's filter narrows within the grants)
  const scopedDriverId = await getLinkedDriverId();
  const scopeDeptIds = await getUserDepartmentIds();
  const deptParam = url.searchParams.get("dept") ?? "";
  const chosenDept =
    /^\d+$/.test(deptParam) && (scopeDeptIds === null || scopeDeptIds.includes(deptParam))
      ? deptParam
      : "";
  const effectiveDeptIds = scopedDriverId
    ? null
    : scopeDeptIds === null
      ? chosenDept
        ? [chosenDept]
        : null
      : chosenDept
        ? [chosenDept]
        : scopeDeptIds;
  const [rows, operations] = await Promise.all([
    mergedPeriodStatements(period, scopedDriverId, effectiveDeptIds),
    listOperationTypes()
  ]);

  // Operation columns follow the dictionary, plus legacy codes still present
  // in this period's trips/statements so totals never lose history
  const opCodes = [
    ...operations.map(o => o.code),
    ...[...new Set(rows.flatMap(r => Object.keys(r.op_counts)))].filter(
      code => !operations.some(o => o.code === code)
    )
  ];

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "G&G PayOps";

  /* ---------- Summary sheet: what the old CSV carried ---------- */
  const summary = workbook.addWorksheet("汇总");
  const headerCells = [
    "车号", "姓名", "类型", "出勤天数",
    ...opCodes,
    "总段数", "总里程(mi)", "加油(gal)", "燃油补助($)", "其他补助($)", "费用($)", "本期工资($)"
  ];
  summary.columns = [
    { width: 18 }, { width: 12 }, { width: 8 }, { width: 10 },
    ...opCodes.map(() => ({ width: 8 })),
    { width: 9 }, { width: 12, style: { numFmt: FMT_MI } },
    { width: 10, style: { numFmt: FMT_ONE } },
    { width: 12, style: { numFmt: FMT_MONEY } },
    { width: 11, style: { numFmt: FMT_MONEY } },
    { width: 11, style: { numFmt: FMT_MONEY } }, { width: 11, style: { numFmt: FMT_MONEY } },
    { width: 13, style: { numFmt: FMT_MONEY } }
  ];
  const title = summary.addRow([`核算周期 ${periodLabel(period)}（${period.start} ~ ${period.end}）`]);
  title.font = { bold: true, size: 12 };
  summary.mergeCells(1, 1, 1, headerCells.length);
  summary.addRow([]);
  const header = summary.addRow(headerCells);
  header.font = { bold: true };
  // 加油(gal): the by-state rollup is the live source; the per-leg ledger sum
  // only covers historical weeks entered before the fuel section existed
  const fuelGal = (r: (typeof rows)[number]) =>
    Number(r.fuel_gal) > 0 ? Number(r.fuel_gal) : Number(r.total_fuel);
  // The summary 本期工资 = the detail sheets' Total: pay + fuel + other subsidies + fees
  const payable = (r: (typeof rows)[number]) =>
    Number(r.total_pay) +
    Number(r.total_fuel_subsidy) +
    Number(r.total_weekend_subsidy) +
    Number(r.total_unload_subsidy) +
    Number(r.total_attendance_subsidy) +
    Number(r.total_custom_fees);
  for (const r of rows) {
    summary.addRow([
      r.trucks, r.full_name, DRIVER_TYPE_LABELS[r.driver_type], r.trip_days,
      ...opCodes.map(code => r.op_counts[code] ?? 0),
      r.leg_count, Math.round(Number(r.total_miles)), fuelGal(r),
      Number(r.total_fuel_subsidy),
      Number(r.total_weekend_subsidy) + Number(r.total_unload_subsidy) + Number(r.total_attendance_subsidy),
      Number(r.total_custom_fees),
      payable(r)
    ]);
  }
  const attended = rows.filter(r => r.leg_count > 0).length;
  const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((acc, r) => acc + pick(r), 0);
  const otherSubsidySum = (r: (typeof rows)[number]) =>
    Number(r.total_weekend_subsidy) + Number(r.total_unload_subsidy) + Number(r.total_attendance_subsidy);
  const totals = summary.addRow([
    "合计", `${attended} 人出勤`, "",
    sum(r => r.trip_days),
    ...opCodes.map(code => sum(r => r.op_counts[code] ?? 0)),
    sum(r => r.leg_count),
    sum(r => Math.round(Number(r.total_miles))), sum(fuelGal),
    sum(r => Number(r.total_fuel_subsidy)), sum(otherSubsidySum),
    sum(r => Number(r.total_custom_fees)),
    sum(payable)
  ]);
  totals.font = { bold: true };

  /* ---------- One detail sheet per attended driver ---------- */
  const opLabels = new Map(operations.map(o => [o.code, o.label]));
  const drivers = rows.filter(r => r.leg_count > 0 || r.id !== null);
  const [legLists, feeLists] = await Promise.all([
    Promise.all(drivers.map(d => driverPeriodTrips(period, d.driver_id))),
    Promise.all(drivers.map(d => statementCustomFees(d.driver_id, period.start)))
  ]);
  const used = new Set<string>(["汇总"]);
  drivers.forEach((d, i) =>
    addDriverSheet(workbook, sheetName(d.full_name, used), d, legLists[i], feeLists[i], period, opLabels)
  );

  const buffer = await workbook.xlsx.writeBuffer();
  const filename = `工资表-${period.start}~${period.end}.xlsx`;
  return new Response(Buffer.from(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="payroll-${period.start}_${period.end}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`
    }
  });
}
