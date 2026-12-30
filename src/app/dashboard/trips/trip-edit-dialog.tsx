"use client";

import * as React from "react";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormGrid, FormError, SubmitButton } from "@/components/form-fields";
import { SubmitButton as GuardedSubmitButton } from "@/components/submit-button";
import { ComboboxField } from "@/components/combobox-field";
import { DateField } from "@/components/date-field";
import { LocationPicker, type LocationOption } from "@/components/location-picker";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  calcFuelSubsidy,
  calcTripWage,
  normVehicleClass,
  resolveWageRule,
  type WageRulesIndex
} from "@/lib/wage";
import type { CalcStatus, DistanceResponse } from "@/lib/distance";
import type { DriverType, OperationType } from "@/lib/labels";
import type { OperationOption } from "../trip-entry-form";
import type { TripEditRow } from "@/lib/queries/trips";
import { updateTrip } from "./actions";

/** Dialog-scale ledger field look, same language as the sheets: black rule on
 *  white for typed cells (focus keeps the black rule — no blue flip; the
 *  has-[] pin covers this string doubling as the DateField group class),
 *  pale route fill for picker triggers */
const fieldInput =
  "border-foreground bg-card focus-visible:border-foreground has-[[data-slot=input-group-control]:focus-visible]:border-foreground";
const fieldPick = "border-foreground bg-route/10 hover:bg-route/20 data-[state=open]:bg-route/20";

/** Label + control + optional hint, the dialog counterpart of a sheet column */
function DialogField({
  label,
  hint,
  hintDanger = false,
  hintAccent = false,
  className,
  children
}: {
  label: string;
  hint?: string;
  hintDanger?: boolean;
  /** Route-accent hint tone (fixed-mileage rule provenance) */
  hintAccent?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid gap-1.5 text-xs font-medium text-muted-foreground", className)}>
      <span>{label}</span>
      {children}
      {hint && (
        <span
          className={`text-[10px] leading-tight font-normal ${
            hintDanger ? "text-destructive" : hintAccent ? "text-route" : "text-muted-foreground"
          }`}
        >
          {hint}
        </span>
      )}
    </div>
  );
}

/** Dictionaries the edit form prices with; the host page passes them down once */
export type TripEditDictionaries = {
  locations: LocationOption[];
  operations: OperationOption[];
  wageRules: WageRulesIndex;
};

/**
 * Pure client-side edit dialog: no navigation, no URL state - the row's data
 * is already in memory, opening/closing is a local boolean. Field set and
 * behavior mirror a home-sheet entry row exactly: location pickers
 * (creatable + map), Google-measured miles on every endpoint change,
 * rule-priced wage with a sticky manual override. Saving goes through the
 * updateTrip server action, which redirects back to the list.
 */
export function TripEditDialog({
  trip,
  dictionaries,
  onClose,
  returnTo
}: {
  /** Null = closed; a change of id remounts the form with fresh state */
  trip: TripEditRow | null;
  dictionaries: TripEditDictionaries;
  onClose: () => void;
  /** Serialized filters the save redirects back to */
  returnTo: string;
}) {
  const { locations, operations, wageRules } = dictionaries;

  // Stored endpoint -> picker value: the loc: pick when the row is in the
  // dictionary, else txt:<code> (an INACTIVE location still resolves by code
  // server-side), else empty
  const endpointInitial = (locationId: string | null, code: string | null) => {
    if (locationId && locations.some(l => l.id === locationId)) return `loc:${locationId}`;
    return code ? `txt:${code}` : "";
  };

  return (
    <Dialog open={trip !== null} onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent
        aria-label="编辑行程"
        className="flex max-h-[90vh] flex-col overflow-hidden"
      >
        <DialogHeader className="mb-0 shrink-0 border-b border-dashed border-line px-5 pt-4 pb-3">
          <DialogTitle>
            {trip ? `编辑行程 · ${trip.driver_name ?? ""}（${trip.trip_date}）` : "编辑行程"}
          </DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {trip && (
            <EditForm
              key={trip.id}
              trip={trip}
              locations={locations}
              operations={operations}
              wageRules={wageRules}
              returnTo={returnTo}
              endpointInitial={endpointInitial}
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditForm({
  trip,
  locations,
  operations,
  wageRules,
  returnTo,
  endpointInitial
}: {
  trip: TripEditRow;
  locations: LocationOption[];
  operations: OperationOption[];
  wageRules: WageRulesIndex;
  returnTo: string;
  endpointInitial: (locationId: string | null, code: string | null) => string;
}) {
  const [dateValue, setDateValue] = React.useState(trip.trip_date);
  const [operation, setOperation] = React.useState(trip.operation);
  // 小车 per-stop pricing: the stored count opens as the value
  const [stopValue, setStopValue] = React.useState(String(trip.stop_count ?? 0));
  const operationRequiresLoad = (code: string) =>
    operations.find(o => o.code === code)?.requires_load ?? true;
  const [loadNoValue, setLoadNoValue] = React.useState(
    !operationRequiresLoad(trip.operation) ? "" : trip.load_no ?? ""
  );
  const [fromValue, setFromValue] = React.useState(() =>
    endpointInitial(trip.from_location_id, trip.from_code)
  );
  const [toValue, setToValue] = React.useState(() =>
    endpointInitial(trip.to_location_id, trip.to_code)
  );
  const [milesValue, setMilesValue] = React.useState(trip.miles || "0");
  // Fuel-up log (US gallons): optional ledger field, never priced - same as entry
  const [fuelValue, setFuelValue] = React.useState(trip.fuel_gallons ?? "");
  const [status, setStatus] = React.useState<CalcStatus>("idle");
  const [manual, setManual] = React.useState(false);
  // Ignore stale responses after a quick endpoint re-pick
  const requestId = React.useRef(0);
  // The stored endpoints' miles ARE the stored miles: the mount run must not
  // measure them (the rule/map figure would overwrite the saved ledger value
  // and ride along on any later save from this dialog). Only a user-picked
  // NEW pair re-measures.
  const storedPair = React.useRef(`${fromValue} ${toValue}`);

  // Sticky manual wage: the stored amount opens as the manual value (it was
  // priced at entry time and must not silently drift on open); hand edits
  // keep it, only 重算 drops back to following the rule
  const [manualPay, setManualPay] = React.useState<string | null>(trip.pay_amount || null);

  // Google-measured miles: every endpoint (re-)pick re-measures, exactly like
  // an entry row; a failed measurement keeps the stored value for hand edits.
  // The stored pair itself never measures: it keeps the stored miles (the
  // mount run is a no-op there; picking away and back restores them)
  React.useEffect(() => {
    if (!fromValue || !toValue) return;
    if (`${fromValue} ${toValue}` === storedPair.current) {
      setMilesValue(trip.miles || "0");
      setManual(false);
      setStatus("idle");
      return;
    }
    const id = ++requestId.current;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/distance?from=${encodeURIComponent(fromValue)}&to=${encodeURIComponent(toValue)}`
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: DistanceResponse = await res.json();
        if (cancelled || id !== requestId.current) return;
        if (typeof data.miles === "number" && data.miles > 0) {
          setStatus(data.source === "rule" ? "rule" : "auto");
          setManual(false);
          setMilesValue(String(data.miles));
        } else {
          setStatus("failed");
        }
      } catch {
        if (!cancelled && id === requestId.current) setStatus("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fromValue, toValue, trip.miles]);

  // Explicit re-measure (the 重测 link): pulls today's rule/map figure for the
  // CURRENT endpoints. Stored rows never measure on their own - this click is
  // the only way to refresh a settled leg's miles (the dialog save persists
  // whatever the input holds, no separate dirty tracking here)
  async function remeasure() {
    if (!fromValue || !toValue) return;
    setStatus("loading");
    const id = ++requestId.current;
    try {
      const res = await fetch(
        `/api/distance?from=${encodeURIComponent(fromValue)}&to=${encodeURIComponent(toValue)}`
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: DistanceResponse = await res.json();
      if (id !== requestId.current) return;
      if (typeof data.miles === "number" && data.miles > 0) {
        setStatus(data.source === "rule" ? "rule" : "auto");
        setManual(false);
        setMilesValue(String(data.miles));
      } else {
        setStatus("failed");
      }
    } catch {
      if (id === requestId.current) setStatus("failed");
    }
  }

  // Free-text endpoints match no price rule (no location id) -> mileage tier
  const wageEndpoint = (value: string) =>
    locations.find(l => `loc:${l.id}` === value) ?? null;

  // The trip prices by its own resolved version: driver department x the
  // truck's class off the snapshot, overridden by the TO endpoint's department
  const rule = React.useMemo(
    () =>
      resolveWageRule(wageRules, trip.department_id, normVehicleClass(trip.vehicle_class), wageEndpoint(toValue)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wageEndpoint closes over the stable locations prop
    [wageRules, trip.department_id, trip.vehicle_class, toValue]
  );
  const mileageMode = rule?.pricing_mode === "MILEAGE";
  const autoPay = React.useMemo(
    () =>
      rule
        ? calcTripWage({
            driverId: trip.driver_id,
            driverType: (trip.driver_type ?? undefined) as DriverType | undefined,
            priceAsDriver: trip.price_as_driver,
            operation: (operation || undefined) as OperationType | undefined,
            miles: Number(milesValue) || 0,
            from: wageEndpoint(fromValue),
            to: wageEndpoint(toValue),
            stopCount: Number(stopValue) || 0,
            rule
          })
        : 0,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wageEndpoint closes over the stable locations prop
    [operation, milesValue, stopValue, fromValue, toValue, rule]
  );

  const payValue = manualPay ?? autoPay.toFixed(2);

  // Owner fuel subsidy: derived from miles, read-only (the server re-snapshots
  // it on save at the then-current rate - never a submitted field)
  const subsidyRate = rule?.fuel_subsidy_rate ?? 0;
  const showSubsidy = trip.driver_type === "OWNER" && subsidyRate > 0;
  const subsidyValue = calcFuelSubsidy({
    driverType: trip.driver_type ?? undefined,
    miles: Number(milesValue) || 0,
    rate: subsidyRate
  }).toFixed(2);

  const phase = !fromValue || !toValue ? "idle" : status;
  const milesHint =
    phase === "loading"
      ? "测算中…"
      : manual
        ? "手动输入"
        : phase === "rule"
          ? "规则里程"
          : phase === "failed"
            ? "未能测算，请手填"
            : "";

  return (
    <form action={updateTrip} aria-label="行程编辑卡">
      <input type="hidden" name="id" value={trip.id} />
      <input type="hidden" name="return_to" value={returnTo} />
      {trip.locked && (
        <FormError message="该行程属司机已确认的工资单（只读）。请先在工资单中「退回编辑」，修改后重新确认。" />
      )}
      <FormGrid>
        <DialogField label="日期">
          <DateField
            name="trip_date"
            value={dateValue}
            onValueChange={setDateValue}
            aria-label="行程日期"
            groupClassName={fieldInput}
          />
        </DialogField>
        <DialogField label="起点">
          <LocationPicker
            name="from_location"
            locations={locations}
            creatable
            value={fromValue}
            placeholder="起点"
            aria-label="行程起点"
            triggerClassName={fieldPick}
            onValueChange={setFromValue}
          />
        </DialogField>
        <DialogField label="终点">
          <LocationPicker
            name="to_location"
            locations={locations}
            creatable
            value={toValue}
            placeholder="终点"
            aria-label="行程终点"
            triggerClassName={fieldPick}
            onValueChange={setToValue}
          />
        </DialogField>
        <DialogField label="操作">
          <ComboboxField
            name="operation"
            defaultValue={operation}
            clearable={false}
            searchable={false}
            aria-label="行程操作"
            triggerClassName={fieldPick}
            onValueChange={value => {
              setOperation(value);
              if (!operationRequiresLoad(value)) setLoadNoValue("");
            }}
            // Code-only labels keep the trigger narrow, same as entry rows
            options={operations.map(op => ({ value: op.code, label: op.code }))}
          />
        </DialogField>
        <DialogField label="Load#">
          <Input
            name="load_no"
            value={loadNoValue}
            onChange={e => setLoadNoValue(e.target.value)}
            disabled={!operationRequiresLoad(operation)}
            maxLength={64}
            placeholder={operationRequiresLoad(operation) ? "如 LD101" : "该操作免填"}
            aria-label="行程 Load#"
            className={`${fieldInput} font-mono font-semibold`}
          />
        </DialogField>
        <DialogField
          label="里程 (mi)"
          hint={milesHint}
          hintDanger={phase === "failed"}
          hintAccent={phase === "rule"}
        >
          <Input
            type="number"
            name="miles"
            min={0}
            step="any"
            value={milesValue}
            onChange={e => {
              setMilesValue(e.target.value);
              setManual(true);
            }}
            aria-label="行程里程"
            className={`${fieldInput} text-right font-mono`}
          />
          {fromValue && toValue && (
            <button type="button" className="linklike" onClick={remeasure}>
              重测
            </button>
          )}
        </DialogField>
        {mileageMode && (
          <DialogField label="停靠点数" hint="小车：工资 = 里程×单价 + 停靠点×停靠价">
            <Input
              type="number"
              name="stop_count"
              min={0}
              max={99}
              step={1}
              value={stopValue}
              onChange={e => setStopValue(e.target.value)}
              aria-label="行程停靠点数"
              className={`${fieldInput} text-right font-mono`}
            />
          </DialogField>
        )}
        {(rule?.unload_subsidy ?? 0) > 0 && (
          <DialogField label="卸货协助" hint="勾选后工资单按补贴参数汇总">
            <label className="flex h-9 items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="row-check"
                name="helped_unload"
                value="1"
                defaultChecked={trip.helped_unload}
                aria-label="行程卸货协助"
              />
              本趟帮忙卸货
            </label>
          </DialogField>
        )}
        <DialogField label="加油 (gal)">
          <Input
            type="number"
            name="fuel_gallons"
            min={0}
            step={0.1}
            value={fuelValue}
            onChange={e => setFuelValue(e.target.value)}
            placeholder="—"
            aria-label="行程加油量"
            className={`${fieldInput} text-right font-mono`}
          />
        </DialogField>
        {showSubsidy && (
          <DialogField
            label="燃油补助 ($)"
            hint={`里程 × $${subsidyRate}/mi · 保存时按当时费率重算`}
          >
            <Input
              readOnly
              value={subsidyValue}
              aria-label="行程燃油补助（只读）"
              className="bg-muted/50 text-right font-mono"
            />
          </DialogField>
        )}
        <DialogField
          label="本趟工资 ($)"
          hint={
            trip.package_id
              ? trip.package_note ?? "打包内 · $0（金额在承价腿上）"
              : manualPay !== null
                ? undefined // rendered inline below: the 重算 action lives in the hint slot
                : dateValue && !rule
                  ? "该日期无生效规则"
                  : undefined
          }
        >
          <>
            <Input
              type="number"
              name="pay_amount"
              min={0}
              step={0.01}
              value={payValue}
              onChange={e => setManualPay(e.target.value)}
              aria-label="行程本趟工资"
              className={`${fieldInput} text-right font-mono`}
            />
            {manualPay !== null && (
              <span className="text-[10px] leading-tight font-normal text-muted-foreground">
                手动 ·{" "}
                <button type="button" className="linklike" onClick={() => setManualPay(null)}>
                  重算
                </button>
              </span>
            )}
          </>
        </DialogField>
        <DialogField label="备注" className="col-span-2 max-md:col-span-1">
          <Textarea
            name="notes"
            defaultValue={trip.notes ?? ""}
            rows={2}
            aria-label="行程备注"
            className={fieldInput}
          />
        </DialogField>
      </FormGrid>
      {trip.locked ? (
        // Backstop only - the entries that can open this dialog hide the
        // edit action for locked legs; a stale page may still slip through
        <GuardedSubmitButton disabled className="mx-4 mb-4 mt-3.5 w-[calc(100%-2rem)] opacity-60">
          已确认只读
        </GuardedSubmitButton>
      ) : (
        <SubmitButton>保存修改</SubmitButton>
      )}
    </form>
  );
}
