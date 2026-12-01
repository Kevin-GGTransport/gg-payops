"use client";

import * as React from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ComboboxField, type ComboboxOption } from "@/components/combobox-field";
import { FormGrid, NumberField, TextField } from "@/components/form-fields";
import type { LocationOption } from "@/components/location-picker";
import type { WageRuleVersionDetail } from "@/lib/queries/wage-rules";
import { saveVersion } from "./actions";

type TierSlot = { miles_from: string; amount: string };
type PriceRow = {
  driver_id: string;
  unit: string;
  /** Endpoint side as "loc:<id>" / "tag:<name>" / "" = any */
  from: string;
  to: string;
  operation: string;
  label: string;
  driver_amount: string;
  owner_amount: string;
};

type DriverOption = { id: string; full_name: string; driver_type: string; price_as_driver: boolean };
type OperationOption = { code: string; label: string };

const PRICE_UNITS = [
  { value: "LEG", label: "按趟" },
  { value: "ROUND_TRIP", label: "按往返" },
  { value: "DAY", label: "按天" }
] as const;

const cellInput =
  "h-8 border-0 bg-transparent px-2 shadow-none rounded-none text-[13px] focus-visible:ring-1";
/** Cell-trigger look for the combo pickers: light like the typed cells,
 *  one step of fill feedback on hover/open */
const cellPickTrigger =
  "h-8 border-0 bg-transparent px-1.5 text-[13px] shadow-none rounded-none hover:bg-muted/40 data-[state=open]:bg-muted/40";

/** Creatable tag option shared by both endpoint pickers - module identity so
 *  memoized rows never re-render their pickers for it */
const tagCustomOption = (text: string) => ({
  value: `tag:${text.slice(0, 40)}`,
  label: `新建类标签 #${text.slice(0, 40)}`,
  description: "在位置管理里给位置打这个标签后生效"
});

/** Compact cell dropdown on the shadcn combo (Popover + Command) - the same
 *  picker family as the 适用司机 column, cell-sized; value submits via the
 *  hidden input like the old native select did */
function CellSelect({
  name,
  value,
  onChange,
  options,
  ariaLabel,
  clearable = false,
  placeholder = "请选择"
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  ariaLabel: string;
  /** Empty value allowed (renders as the placeholder pick) */
  clearable?: boolean;
  placeholder?: string;
}) {
  return (
    <ComboboxField
      name={name}
      value={value}
      onValueChange={onChange}
      options={options}
      clearable={clearable}
      searchable={false}
      placeholder={placeholder}
      aria-label={ariaLabel}
      triggerClassName={cellPickTrigger}
    />
  );
}

/**
 * One price-rule row, memoized: a keystroke in any cell used to re-render
 * every row's five pickers (Popover + Command each). Props are all stable
 * identities except the edited row's own slice, so only that row re-renders.
 * key/index stay positional on purpose - the FormData contract is positional.
 */
const PriceRuleRow = React.memo(function PriceRuleRow({
  index,
  row,
  hidden,
  driverPickOptions,
  sideOptions,
  operationOptions,
  sideLabelFor,
  onFieldChange,
  onRemove
}: {
  index: number;
  row: PriceRow;
  /** Driver lens: filtered-out rows stay mounted (hidden) so positional
   *  names never shift while the lens is active */
  hidden: boolean;
  driverPickOptions: ReadonlyArray<ComboboxOption>;
  sideOptions: ReadonlyArray<ComboboxOption>;
  operationOptions: ReadonlyArray<{ value: string; label: string }>;
  sideLabelFor: (value: string) => string | undefined;
  onFieldChange: (index: number, patch: Partial<PriceRow>) => void;
  onRemove: (index: number) => void;
}) {
  const i = index;
  return (
    <tr className={hidden ? "hidden" : undefined}>
      <td>
        <ComboboxField
          name={`price_${i}_driver_id`}
          value={row.driver_id}
          placeholder="所有人"
          searchPlaceholder="搜索姓名"
          clearable
          triggerClassName="h-8 w-32 text-[13px]"
          onValueChange={value => onFieldChange(i, { driver_id: value })}
          aria-label={`价格规则 ${i + 1} 适用司机`}
          options={driverPickOptions}
        />
      </td>
      <td>
        <ComboboxField
          name={`price_${i}_from`}
          value={row.from}
          placeholder="任意"
          searchPlaceholder="标签或位置代码"
          clearable
          triggerClassName="h-8 w-28 text-[13px]"
          onValueChange={value => onFieldChange(i, { from: value })}
          aria-label={`价格规则 ${i + 1} 起点`}
          labelForValue={sideLabelFor}
          options={sideOptions}
          customOption={tagCustomOption}
        />
      </td>
      <td>
        <ComboboxField
          name={`price_${i}_to`}
          value={row.to}
          placeholder="任意"
          searchPlaceholder="标签或位置代码"
          clearable
          triggerClassName="h-8 w-28 text-[13px]"
          onValueChange={value => onFieldChange(i, { to: value })}
          aria-label={`价格规则 ${i + 1} 终点`}
          labelForValue={sideLabelFor}
          options={sideOptions}
          customOption={tagCustomOption}
        />
      </td>
      <td>
        <CellSelect
          name={`price_${i}_operation`}
          value={row.operation}
          onChange={value => onFieldChange(i, { operation: value })}
          options={operationOptions}
          clearable
          placeholder="不限"
          ariaLabel={`价格规则 ${i + 1} 操作限定`}
        />
      </td>
      <td>
        <CellSelect
          name={`price_${i}_unit`}
          value={row.unit}
          onChange={value => onFieldChange(i, { unit: value })}
          options={PRICE_UNITS}
          ariaLabel={`价格规则 ${i + 1} 计价类型`}
        />
      </td>
      <td>
        <Input
          name={`price_${i}_label`}
          value={row.label}
          onChange={e => onFieldChange(i, { label: e.target.value })}
          maxLength={100}
          placeholder="如 东湾海柜一圈"
          aria-label={`价格规则 ${i + 1} 规则名`}
          className={`${cellInput} w-40`}
        />
      </td>
      <td>
        <Input
          type="number"
          name={`price_${i}_driver_amount`}
          min={0}
          step={0.01}
          value={row.driver_amount}
          onChange={e => onFieldChange(i, { driver_amount: e.target.value })}
          aria-label={`价格规则 ${i + 1} 司机价`}
          className={`${cellInput} w-24 text-right font-mono`}
        />
      </td>
      <td>
        <Input
          type="number"
          name={`price_${i}_owner_amount`}
          min={0}
          step={0.01}
          value={row.owner_amount}
          onChange={e => onFieldChange(i, { owner_amount: e.target.value })}
          placeholder="×乘数"
          aria-label={`价格规则 ${i + 1} 车主价`}
          className={`${cellInput} w-24 text-right font-mono`}
        />
      </td>
      <td className="actions">
        <Button
          type="button"
          variant="ghost"
          className="h-7 px-2 text-xs text-destructive"
          onClick={() => onRemove(i)}
          aria-label={`删除价格规则 ${i + 1}`}
        >
          <XIcon className="size-3.5" />
        </Button>
      </td>
    </tr>
  );
});

/** One mileage-tier row, memoized alongside the price rows (a tier keystroke
 *  must not reconcile the price table, and vice versa) */
const TierRow = React.memo(function TierRow({
  index,
  row,
  onFieldChange,
  onRemove
}: {
  index: number;
  row: TierSlot;
  onFieldChange: (index: number, patch: Partial<TierSlot>) => void;
  onRemove: (index: number) => void;
}) {
  const i = index;
  return (
    <tr>
      <td>
        <Input
          type="number"
          name={`tier_${i}_miles_from`}
          min={1}
          value={row.miles_from}
          onChange={e => onFieldChange(i, { miles_from: e.target.value })}
          aria-label={`第 ${i + 1} 档起算里程`}
          className={`${cellInput} w-24 font-mono`}
        />
      </td>
      <td>
        <Input
          type="number"
          name={`tier_${i}_amount`}
          min={0}
          step={0.01}
          value={row.amount}
          onChange={e => onFieldChange(i, { amount: e.target.value })}
          aria-label={`第 ${i + 1} 档司机价`}
          className={`${cellInput} w-28 text-right font-mono`}
        />
      </td>
      <td className="actions">
        <Button
          type="button"
          variant="ghost"
          className="h-7 px-2 text-xs text-destructive"
          onClick={() => onRemove(i)}
          aria-label={`删除第 ${i + 1} 档`}
        >
          <XIcon className="size-3.5" />
        </Button>
      </td>
    </tr>
  );
});

/**
 * Whole-ruleset editor for one wage-rule version: the price-rule table is the
 * ONLY pricing primitive (适用司机 x 起点/终点位置 x 操作 x 计价单位 x 两档价),
 * with the mileage tiers as the no-match fallback. Positional FormData, same
 * convention as the entry sheet. Saves in place - the ACTIVE version takes
 * effect immediately, INACTIVE versions are editable presets.
 */
export function RulesEditor({
  version,
  drivers,
  operations,
  locations
}: {
  version: WageRuleVersionDetail;
  drivers: DriverOption[];
  operations: OperationOption[];
  locations: LocationOption[];
}) {
  const [tiers, setTiers] = React.useState<TierSlot[]>(
    version.tiers.map(t => ({
      miles_from: String(t.miles_from),
      amount: Number(t.amount).toFixed(2)
    }))
  );
  const [prices, setPrices] = React.useState<PriceRow[]>(
    version.price_rules.map(rule => ({
      driver_id: rule.driver_id ?? "",
      unit: rule.unit,
      from: rule.from_location_id
        ? `loc:${rule.from_location_id}`
        : rule.from_tag
          ? `tag:${rule.from_tag}`
          : "",
      to: rule.to_location_id
        ? `loc:${rule.to_location_id}`
        : rule.to_tag
          ? `tag:${rule.to_tag}`
          : "",
      operation: rule.operation ?? "",
      label: rule.label ?? "",
      driver_amount: rule.driver_amount.toFixed(2),
      owner_amount: rule.owner_amount === null ? "" : rule.owner_amount.toFixed(2)
    }))
  );
  // Driver lens over the price table: "" = everyone (rules + unscoped)
  const [driverFilter, setDriverFilter] = React.useState("");

  const driverOptions = React.useMemo(
    () => drivers.map(d => ({ value: d.id, label: d.full_name })),
    [drivers]
  );
  // Driver picker options: searchable, grouped 司机/车主, pricing identity hint
  const driverPickOptions = React.useMemo(
    () =>
      drivers.map(d => ({
        value: d.id,
        label: d.full_name,
        group: d.driver_type === "OWNER" ? "车主" : "司机",
        description: d.price_as_driver ? "按司机价计价" : undefined
      })),
    [drivers]
  );
  // Endpoint picker options: every tag in use + every location, tag creatable
  const sideOptions = React.useMemo(() => {
    const tags = [...new Set(locations.map(l => l.class_tag).filter(Boolean))] as string[];
    return [
      ...tags.map(tag => ({ value: `tag:${tag}`, label: `#${tag}`, group: "类标签" })),
      ...locations.map(l => ({ value: `loc:${l.id}`, label: l.code, group: "位置" }))
    ];
  }, [locations]);
  const sideLabelFor = React.useCallback(
    (value: string) => {
      if (value.startsWith("tag:")) return `#${value.slice(4)}`;
      if (value.startsWith("loc:")) {
        const loc = locations.find(l => l.id === value.slice(4));
        return loc ? loc.code : undefined;
      }
      return undefined;
    },
    [locations]
  );
  const operationCellOptions = React.useMemo(
    () => operations.map(op => ({ value: op.code, label: op.code })),
    [operations]
  );

  // Stable row callbacks: the memoized rows take (index, patch) so one edit
  // re-renders only the edited row
  const updatePrice = React.useCallback(
    (i: number, patch: Partial<PriceRow>) =>
      setPrices(current => current.map((r, j) => (j === i ? { ...r, ...patch } : r))),
    []
  );
  const removePrice = React.useCallback(
    (i: number) => setPrices(current => current.filter((_, j) => j !== i)),
    []
  );
  const updateTier = React.useCallback(
    (i: number, patch: Partial<TierSlot>) =>
      setTiers(current => current.map((t, j) => (j === i ? { ...t, ...patch } : t))),
    []
  );
  const removeTier = React.useCallback(
    (i: number) => setTiers(current => current.filter((_, j) => j !== i)),
    []
  );

  const overage = Number(version.overage_increment);
  // New band = the next multiple of 50 above the last one (1 -> 50 -> 100 ...)
  const addTier = () =>
    setTiers(current => {
      const last = current[current.length - 1];
      const nextFrom = last
        ? String((Math.floor(Number(last.miles_from) / 50) + 1) * 50)
        : "1";
      return [
        ...current,
        {
          miles_from: nextFrom,
          amount: last ? (Number(last.amount) + overage).toFixed(2) : "50.00"
        }
      ];
    });
  const addPrice = () =>
    setPrices(current => [
      ...current,
      {
        driver_id: driverFilter,
        unit: "LEG",
        from: "",
        to: "",
        operation: "",
        label: "",
        driver_amount: "",
        owner_amount: ""
      }
    ]);

  // Calculation mode of this version (TIER = mileage bands, MILEAGE = the
  // 小车's per-mile + per-stop): the mode is version state, the tier table
  // only applies in TIER mode
  const [calcMode, setCalcMode] = React.useState<"TIER" | "MILEAGE">(version.pricing_mode === "MILEAGE" ? "MILEAGE" : "TIER");

  return (
    <form id="wage-rules-edit" action={saveVersion} aria-label="工资规则编辑">
      <input type="hidden" name="id" value={version.id} />
      <input type="hidden" name="tier_count" value={calcMode === "MILEAGE" ? 0 : tiers.length} />
      <input type="hidden" name="price_count" value={prices.length} />

      <div className="grid gap-5 px-4 py-4">
        <FormGrid className="gap-x-3 px-0 pt-0 md:grid-cols-6">
          <TextField
            label="版本名"
            name="name"
            required
            defaultValue={version.name}
            maxLength={120}
            className="md:col-span-3"
          />
          <NumberField
            label="车主乘数（×）"
            name="owner_multiplier"
            min={0.01}
            step={0.01}
            defaultValue={Number(version.owner_multiplier).toFixed(2)}
            className="md:col-span-2"
          />
          <NumberField
            label="燃油补助（$/mi）"
            name="fuel_subsidy_rate"
            min={0}
            step={0.001}
            defaultValue={String(Number(version.fuel_subsidy_rate))}
            className="md:col-span-2"
          />
          <NumberField
            label="BOBTAIL 乘数（×）"
            name="bobtail_multiplier"
            min={0.01}
            step={0.01}
            defaultValue={Number(version.bobtail_multiplier).toFixed(2)}
            className="md:col-span-2"
          />
          <NumberField
            label="超档递增（$）"
            name="overage_increment"
            min={0}
            step={0.01}
            defaultValue={Number(version.overage_increment).toFixed(2)}
            className="md:col-span-2"
          />
          <NumberField
            label="超档带宽（mi）"
            name="overage_band_miles"
            min={1}
            step={1}
            defaultValue={String(version.overage_band_miles)}
            className="md:col-span-2"
          />
        </FormGrid>

        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            计价方式（决定兜底算法：里程档 vs 按里程+停靠点）
          </p>
          <div className="flex flex-wrap items-center gap-4 text-[13px]">
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="pricing_mode"
                value="TIER"
                checked={calcMode === "TIER"}
                onChange={() => setCalcMode("TIER")}
              />
              里程档（普通大车）
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="pricing_mode"
                value="MILEAGE"
                checked={calcMode === "MILEAGE"}
                onChange={() => setCalcMode("MILEAGE")}
              />
              按里程 + 停靠点（小车）
            </label>
          </div>
          {calcMode === "MILEAGE" && (
            <FormGrid className="mt-3 gap-x-3 px-0 md:grid-cols-6">
              <NumberField
                label="里程单价（$/mi）"
                name="per_mile_rate"
                min={0.001}
                step={0.001}
                defaultValue={String(Number(version.per_mile_rate ?? 0))}
                className="md:col-span-2"
              />
              <NumberField
                label="每停靠点（$）"
                name="per_stop_amount"
                min={0}
                step={0.01}
                defaultValue={String(Number(version.per_stop_amount ?? 0))}
                className="md:col-span-2"
              />
            </FormGrid>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            补贴参数（0 = 关闭；周末/出勤按天、卸货按腿，工资单自动汇总）
          </p>
          <FormGrid className="gap-x-3 px-0 md:grid-cols-6">
            <NumberField
              label="周末加班（$/天）"
              name="weekend_subsidy"
              min={0}
              step={0.01}
              defaultValue={Number(version.weekend_subsidy).toFixed(2)}
              className="md:col-span-2"
            />
            <NumberField
              label="卸货补贴（$/腿）"
              name="unload_subsidy"
              min={0}
              step={0.01}
              defaultValue={Number(version.unload_subsidy).toFixed(2)}
              className="md:col-span-2"
            />
            <NumberField
              label="出勤补助（$/天）"
              name="attendance_subsidy"
              min={0}
              step={0.01}
              defaultValue={Number(version.attendance_subsidy).toFixed(2)}
              className="md:col-span-2"
            />
            <NumberField
              label="日里程补助（$/天）"
              name="daily_miles_subsidy"
              min={0}
              step={0.01}
              defaultValue={Number(version.daily_miles_subsidy).toFixed(2)}
              className="md:col-span-2"
            />
            <NumberField
              label="日里程阈值（mi）"
              name="daily_miles_threshold"
              min={0}
              step={0.1}
              defaultValue={Number(version.daily_miles_threshold).toFixed(1)}
              className="md:col-span-2"
            />
          </FormGrid>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">
              价格规则（按趟=终价；不限操作的按趟价遇 BOBTAIL 仍乘折扣，绑定 BOBTAIL 的价不打折；按往返/按天=录入打包建议价；都没命中走里程档）
            </p>
          </div>
          <div className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
            <span>按司机看价：</span>
            <ComboboxField
              value={driverFilter}
              onValueChange={setDriverFilter}
              options={driverOptions}
              clearable
              searchable
              placeholder="所有人"
              aria-label="按司机筛选价格规则"
              triggerClassName="h-8 rounded border border-line bg-card px-2 text-[13px] w-44"
            />
          </div>
          <table>
            <thead>
              <tr>
                <th>适用司机</th>
                <th>起点</th>
                <th>终点</th>
                <th>操作</th>
                <th>类型</th>
                <th>规则名</th>
                <th className="num">司机价 ($)</th>
                <th className="num">车主价 ($)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {/* All rows stay in the DOM (filtered ones hidden) so positional
                  names never shift while the lens is active */}
              {prices.map((price, i) => (
                <PriceRuleRow
                  key={i}
                  index={i}
                  row={price}
                  hidden={Boolean(driverFilter && price.driver_id !== driverFilter && price.driver_id !== "")}
                  driverPickOptions={driverPickOptions}
                  sideOptions={sideOptions}
                  operationOptions={operationCellOptions}
                  sideLabelFor={sideLabelFor}
                  onFieldChange={updatePrice}
                  onRemove={removePrice}
                />
              ))}
              {prices.length === 0 && (
                <tr>
                  <td colSpan={9} className="empty">
                    无价格规则；所有定价都在这里添加
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <button type="button" className="add-row-bar" onClick={addPrice}>
            <PlusIcon className="size-3.5" />
            添加价格规则
          </button>
        </div>

        {calcMode === "TIER" && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-xs font-medium text-muted-foreground">
                里程档位（兜底：无规则命中的行程按此计价；首档 1、边界递增即可，超档按上方带宽递增）
              </p>
            </div>
            <table>
              <thead>
                <tr>
                  <th>起算里程 (mi)</th>
                  <th className="num">司机价 ($)</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {tiers.map((tier, i) => (
                  <TierRow
                    key={i}
                    index={i}
                    row={tier}
                    onFieldChange={updateTier}
                    onRemove={removeTier}
                  />
                ))}
              </tbody>
            </table>
            <button type="button" className="add-row-bar" onClick={addTier}>
              <PlusIcon className="size-3.5" />
              添加档位
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
