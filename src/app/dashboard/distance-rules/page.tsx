import type { Metadata } from "next";
import Link from "next/link";
import { ModalShell } from "@/components/modal-shell";
import { PageHeader } from "@/components/page-header";
import { LedgerPanel } from "@/components/ledger";
import { FormGrid, NumberField, TextareaField, SubmitButton, FormError } from "@/components/form-fields";
import { FlashToast } from "@/components/flash-toast";
import { ComboboxField } from "@/components/combobox-field";
import { ToolbarSearch } from "@/components/crud-toolbar";
import { requirePermission, getUserPermissions } from "@/lib/permissions";
import { firstValue, formField, parseCrudParams, type SearchParams } from "@/lib/search-params";
import { LOCATION_TYPE_LABELS } from "@/lib/labels";
import { listDistanceRules, getDistanceRuleById } from "@/lib/queries/distance-rules";
import { activeLocationOptions } from "@/lib/queries/locations";
import { saveDistanceRule } from "./actions";
import { DistanceRulesTable } from "./distance-rules-table";

export const metadata: Metadata = { title: "固定里程 · G&G PayOps" };

const ERROR_MESSAGES: Record<string, string> = {
  missing_from: "请选择开始地点。",
  missing_to: "请选择结束地点。",
  bad_location: "所选地点不存在，请刷新后重试。",
  same_location: "开始与结束地点不能相同。",
  bad_miles: "里程必须是大于 0 的整数。",
  dup_pair: "这两个地点之间已有固定里程规则（双向共用一条），请编辑或启停原规则。",
  missing_rule: "该规则不存在，请刷新后重试。"
};

export default async function DistanceRulesPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission("distance_rule.read");
  const canWrite = (await getUserPermissions()).has("distance_rule.write");
  const sp = await searchParams;

  const q = (firstValue(sp.q) ?? "").trim();
  const { editId, errorCode, isNew, savedMessage } = parseCrudParams(sp, {
    "1": "固定里程规则已保存",
    status: "状态已更新"
  });

  const [rules, editing, locations] = await Promise.all([
    listDistanceRules({ q }),
    editId ? getDistanceRuleById(editId) : Promise.resolve(null),
    activeLocationOptions()
  ]);

  const values = {
    from: formField(sp, "from_location", editing ? `loc:${editing.from_location_id}` : ""),
    to: formField(sp, "to_location", editing ? `loc:${editing.to_location_id}` : ""),
    // "25.00" -> "25" so the edit form shows the ledgered integer
    miles: formField(sp, "miles", editing ? String(Number(editing.miles)) : ""),
    note: formField(sp, "note", editing?.note ?? "")
  };

  const locationOptions = locations.map(l => ({
    value: `loc:${l.id}`,
    label: l.code,
    description: l.address ?? l.name,
    group: LOCATION_TYPE_LABELS[l.location_type]
  }));

  // Edit rows may reference a since-deactivated location the picker no longer
  // lists - re-add it (serializable: options ride props, not a callback) so the
  // stored selection reads instead of blanking
  const pickerOptions = [...locationOptions];
  if (editing) {
    const stale = [
      { id: editing.from_location_id, code: editing.from_code, name: editing.from_name },
      { id: editing.to_location_id, code: editing.to_code, name: editing.to_name }
    ];
    for (const loc of stale) {
      if (!pickerOptions.some(o => o.value === `loc:${loc.id}`)) {
        pickerOptions.push({ value: `loc:${loc.id}`, label: loc.code, description: loc.name, group: "已停用" });
      }
    }
  }

  return (
    <>
      <PageHeader
        title="固定里程"
        description="地点对的固定里程：起终点命中规则时，录入行程自动带入该里程并跳过测算（仍可手改）；双向共用一条，A↔B 同值；停用后恢复按地图测算。"
        actions={canWrite ? <Link className="button button-quiet" href="/dashboard/distance-rules?new=1">新增固定里程</Link> : undefined}
      />
      {savedMessage && <FlashToast message={savedMessage} param="saved" />}

      <section aria-label="固定里程名单">
        <div className="toolbar">
          <ToolbarSearch
            basePath="/dashboard/distance-rules"
            query={q}
            placeholder="搜索地点代码或名称"
            ariaLabel="搜索固定里程规则"
          />
        </div>

        <LedgerPanel>
          <DistanceRulesTable
            rules={rules}
            canWrite={canWrite}
            empty="还没有固定里程规则。点右上角新增，起终点命中即自动带入。"
          />
        </LedgerPanel>
      </section>

      <ModalShell
        open={canWrite && (isNew || Boolean(editing) || Boolean(errorCode))}
        closeHref="/dashboard/distance-rules"
        title={editing ? `编辑 ${editing.from_code} ↔ ${editing.to_code}` : "新增固定里程"}
      >
        <form action={saveDistanceRule} aria-label="固定里程登记卡">
          <input type="hidden" name="id" value={editing?.id ?? ""} />
          <FormError message={errorCode ? ERROR_MESSAGES[errorCode] : undefined} />
          <FormGrid>
            <ComboboxField
              label="开始地点"
              name="from_location"
              defaultValue={values.from}
              placeholder="请选择地点"
              searchPlaceholder="搜索代码或名称"
              clearable={false}
              mono
              options={pickerOptions}
            />
            <ComboboxField
              label="结束地点"
              name="to_location"
              defaultValue={values.to}
              placeholder="请选择地点"
              searchPlaceholder="搜索代码或名称"
              clearable={false}
              mono
              options={pickerOptions}
            />
            <NumberField
              label="固定里程 (mi)"
              name="miles"
              required
              min={1}
              step={1}
              placeholder="如 25"
              defaultValue={values.miles}
            />
            <TextareaField
              label="备注"
              name="note"
              placeholder="如 谈判口径、结算依据"
              defaultValue={values.note}
            />
          </FormGrid>
          <span className="block px-4 pt-2 text-[11px] font-normal leading-tight text-muted-foreground">
            两个方向共用这条规则；按 mil 计价的行程以带入的里程为计算基础。
          </span>
          <SubmitButton>{editing ? "保存修改" : "登记固定里程"}</SubmitButton>
        </form>
      </ModalShell>
    </>
  );
}
