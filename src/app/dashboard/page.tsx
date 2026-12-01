import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { FlashToast } from "@/components/flash-toast";
import { FormError } from "@/components/form-fields";
import { requireUser } from "@/lib/auth";
import { firstPermittedHref, getUserDepartmentIds, getUserPermissions } from "@/lib/permissions";
import { defaultPeriod, periodOf } from "@/lib/period";
import { firstValue, type SearchParams } from "@/lib/search-params";
import { activeDriverOptions } from "@/lib/queries/drivers";
import { activeLocationOptions } from "@/lib/queries/locations";
import { activeOperationOptions } from "@/lib/queries/operations";
import { activeTruckOptions } from "@/lib/queries/trucks";
import { loadWageRules } from "@/lib/queries/wage-rules";
import { activeStateOptions, fuelDetailByDriver } from "@/lib/queries/fuel";
import { customFeesByDriver } from "@/lib/queries/fees";
import {
  TripEntryForm,
  type FeeRowDefault,
  type FuelRowDefault,
  type RefillGroup
} from "./trip-entry-form";

export const metadata: Metadata = { title: "录入行程 · G&G PayOps" };

const ERROR_MESSAGES: Record<string, string> = {
  missing_driver: "请选择司机 / 车主（行程必须记在一位司机名下）。",
  no_rows: "请至少录入一段行程。",
  missing_operation: "操作类型字典为空，请先在「操作类型」页登记。",
  fuel_missing_truck: "该组录了加油但未选车号（加油记录随车号快照记入工资单）。",
  fuel_missing_state: "该行加油未选择州。",
  fuel_bad_state: "该行加油的州不在字典中，请重新选择。",
  fee_missing_label: "该行费用未填写名称。"
};

export default async function EntryPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireUser();
  // Entry is a trip.write page: accounts without it (a driver, say) land on
  // their first permitted module instead of staring at a 403
  const permissions = await getUserPermissions();
  if (!permissions.has("trip.write")) {
    redirect(firstPermittedHref(permissions));
  }
  const sp = await searchParams;

  const errorCode = firstValue(sp.error);
  const grpParam = Number.parseInt(firstValue(sp.grp) ?? "", 10);
  const grp = Number.isFinite(grpParam) && grpParam >= 1 ? grpParam : undefined;
  const legParam = Number.parseInt(firstValue(sp.leg) ?? "", 10);
  const leg = Number.isFinite(legParam) && legParam >= 1 ? legParam : undefined;
  const fuelParam = Number.parseInt(firstValue(sp.fuel) ?? "", 10);
  const fuelRow = Number.isFinite(fuelParam) && fuelParam >= 1 ? fuelParam : undefined;
  const feeParam = Number.parseInt(firstValue(sp.fee) ?? "", 10);
  const feeRow = Number.isFinite(feeParam) && feeParam >= 1 ? feeParam : undefined;
  const saved = Number.parseInt(firstValue(sp.saved) ?? "", 10);
  const savedCount = Number.isFinite(saved) && saved >= 1 ? saved : undefined;
  // Tab to open first (0-based group index; redirect sets it after a
  // single-tab submit or to jump straight at the failing group)
  const tabParam = Number.parseInt(firstValue(sp.tab) ?? "", 10);
  const initialActiveIndex =
    Number.isFinite(tabParam) && tabParam >= 0 ? tabParam : undefined;
  // Sheet-cover period (a Saturday); defaults to the week that just closed
  const periodRaw = firstValue(sp.period) ?? "";
  const initialPeriodStart =
    /^\d{4}-\d{2}-\d{2}$/.test(periodRaw) && new Date(periodRaw).toString() !== "Invalid Date"
      ? periodOf(periodRaw).start
      : defaultPeriod().start;
  const periodTripsHref = `/dashboard/trips?view=period&period=${initialPeriodStart}`;

  // Refill groups after a failed submit: f_group_count tells how many groups to
  // rebuild; each group restores its driver and its own rows (dates live per row)
  const refillCount = Number.parseInt(firstValue(sp.f_group_count) ?? "", 10);
  const refillGroups: RefillGroup[] | undefined =
    Number.isFinite(refillCount) && refillCount >= 1
      ? Array.from({ length: refillCount }, (_, g) => {
          const rowCount = Number.parseInt(firstValue(sp[`f_g_${g}_row_count`]) ?? "", 10);
          const rows =
            Number.isFinite(rowCount) && rowCount >= 1
              ? Array.from({ length: rowCount }, (_, i) => ({
                  trip_date: firstValue(sp[`f_g_${g}_row_${i}_trip_date`]) ?? "",
                  operation: firstValue(sp[`f_g_${g}_row_${i}_operation`]) ?? "",
                  from: firstValue(sp[`f_g_${g}_row_${i}_from_location`]) ?? "",
                  to: firstValue(sp[`f_g_${g}_row_${i}_to_location`]) ?? "",
                  load_no: firstValue(sp[`f_g_${g}_row_${i}_load_no`]) ?? "",
                  stop_count: firstValue(sp[`f_g_${g}_row_${i}_stop_count`]) ?? "",
                  helped_unload: firstValue(sp[`f_g_${g}_row_${i}_helped_unload`]) ?? "",
                  miles: firstValue(sp[`f_g_${g}_row_${i}_miles`]) ?? "",
                  pay_amount: firstValue(sp[`f_g_${g}_row_${i}_pay_amount`]) ?? "",
                  notes: firstValue(sp[`f_g_${g}_row_${i}_notes`]) ?? ""
                }))
              : [];
          // Fuel-section rows of the failed submit (content rows, renumbered)
          const fuelCount = Number.parseInt(
            firstValue(sp[`f_g_${g}_fuel_row_count`]) ?? "",
            10
          );
          const fuelRows: FuelRowDefault[] =
            Number.isFinite(fuelCount) && fuelCount >= 1
              ? Array.from({ length: fuelCount }, (_, i) => ({
                  state: firstValue(sp[`f_g_${g}_fuel_row_${i}_state_code`]) ?? "",
                  gallons: firstValue(sp[`f_g_${g}_fuel_row_${i}_gallons`]) ?? "",
                  miles: firstValue(sp[`f_g_${g}_fuel_row_${i}_miles`]) ?? "",
                  amount: firstValue(sp[`f_g_${g}_fuel_row_${i}_amount`]) ?? "",
                  note: firstValue(sp[`f_g_${g}_fuel_row_${i}_note`]) ?? ""
                }))
              : [];
          // Custom-fee rows of the failed submit (content rows, renumbered)
          const feeCount = Number.parseInt(
            firstValue(sp[`f_g_${g}_fee_row_count`]) ?? "",
            10
          );
          const feeRows: FeeRowDefault[] =
            Number.isFinite(feeCount) && feeCount >= 1
              ? Array.from({ length: feeCount }, (_, i) => ({
                  label: firstValue(sp[`f_g_${g}_fee_row_${i}_label`]) ?? "",
                  amount: firstValue(sp[`f_g_${g}_fee_row_${i}_amount`]) ?? "",
                  miles: firstValue(sp[`f_g_${g}_fee_row_${i}_miles`]) ?? "",
                  note: firstValue(sp[`f_g_${g}_fee_row_${i}_note`]) ?? ""
                }))
              : [];
          return {
            driverId: firstValue(sp[`f_g_${g}_driver_id`]) ?? "",
            truckId: firstValue(sp[`f_g_${g}_truck_id`]) ?? "",
            rows,
            pkgState: firstValue(sp[`f_g_${g}_pkg_state`]) ?? "",
            fuelRows: fuelRows.length > 0 ? fuelRows : undefined,
            feeRows: feeRows.length > 0 ? feeRows : undefined
          };
        })
      : undefined;

  // Department scope narrows the driver/truck pickers: a scoped finance
  // account enters trips only for its granted departments' people and trucks
  const scopeDeptIds = await getUserDepartmentIds();
  const [drivers, trucks, locations, operations, wageRules, states, fuelSaved, feesSaved] =
    await Promise.all([
      activeDriverOptions(scopeDeptIds),
      activeTruckOptions(scopeDeptIds),
      activeLocationOptions(),
      activeOperationOptions(),
      loadWageRules(),
      activeStateOptions(),
      fuelDetailByDriver(initialPeriodStart, scopeDeptIds),
      customFeesByDriver(initialPeriodStart, scopeDeptIds)
    ]);
  // Saved fuel rows become the fuel section's string-valued defaults
  const fuelByDriver: Record<string, FuelRowDefault[]> = Object.fromEntries(
    Object.entries(fuelSaved).map(([driverId, rows]) => [
      driverId,
      rows.map(r => ({
        state: r.stateCode,
        gallons: String(r.gallons),
        miles: String(r.miles),
        amount: String(r.amount),
        note: r.note
      }))
    ])
  );
  // Saved fee rows become the fee section's string-valued defaults
  const feesByDriver: Record<string, FeeRowDefault[]> = Object.fromEntries(
    Object.entries(feesSaved).map(([driverId, rows]) => [
      driverId,
      rows.map(r => ({
        label: r.label,
        // 0 reads as the empty placeholder, not a typed "0"
        amount: r.amount > 0 ? String(r.amount) : "",
        miles: r.miles > 0 ? String(r.miles) : "",
        note: r.note
      }))
    ])
  );

  const errorMessage = errorCode
    ? errorCode in ERROR_MESSAGES
      ? grp && leg
        ? `第 ${grp} 组第 ${leg} 程：${ERROR_MESSAGES[errorCode]}`
        : grp && fuelRow
          ? `第 ${grp} 组加油第 ${fuelRow} 行：${ERROR_MESSAGES[errorCode]}`
          : grp && feeRow
            ? `第 ${grp} 组费用第 ${feeRow} 行：${ERROR_MESSAGES[errorCode]}`
            : grp
              ? `第 ${grp} 组：${ERROR_MESSAGES[errorCode]}`
              : ERROR_MESSAGES[errorCode]
      : "录入出错，请检查后重试。"
    : undefined;

  const driverParam = firstValue(sp.driver) ?? "";
  const preselectedDriver = drivers.some(d => d.id === driverParam) ? driverParam : "";

  return (
    <>
      <PageHeader
        title="录入行程"
        description="一个司机一个标签页，里程与工资自动测算；起点 / 终点可选位置库或直接输入地址。"
      />

      {savedCount !== undefined && (
        <FlashToast
          message={`已记入 ${savedCount} 段行程`}
          param="saved"
          actionLabel="查看工资"
          actionHref={periodTripsHref}
        />
      )}
      <FormError message={errorMessage} />

      <TripEntryForm
        drivers={drivers}
        trucks={trucks}
        locations={locations}
        operations={operations}
        wageRules={wageRules}
        states={states}
        fuelByDriver={fuelByDriver}
        feesByDriver={feesByDriver}
        defaultDriverId={preselectedDriver}
        refillGroups={refillGroups}
        initialActiveIndex={initialActiveIndex}
        initialPeriodStart={initialPeriodStart}
      />
    </>
  );
}
