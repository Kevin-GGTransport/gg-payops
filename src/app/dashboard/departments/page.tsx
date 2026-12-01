import type { Metadata } from "next";
import Link from "next/link";
import { ModalShell } from "@/components/modal-shell";
import { PageHeader } from "@/components/page-header";
import { LedgerPanel } from "@/components/ledger";
import { FormError, FormGrid, NumberField, SubmitButton, TextField, TextareaField } from "@/components/form-fields";
import { FlashToast } from "@/components/flash-toast";
import { requirePermission, getUserPermissions } from "@/lib/permissions";
import { formField, parseCrudParams, type SearchParams } from "@/lib/search-params";
import { getDepartmentById, listDepartments } from "@/lib/queries/departments";
import { saveDepartment } from "./actions";
import { DepartmentsTable } from "./departments-table";

export const metadata: Metadata = { title: "部门管理 · G&G PayOps" };

const ERROR_MESSAGES: Record<string, string> = {
  missing_code: "请填写部门代号。",
  bad_code: "部门代号限 16 位以内（建议大写字母，如 CA / SAV）。",
  dup_code: "这个部门代号已存在。",
  missing_department: "该部门不存在，请刷新后重试。"
};

export default async function DepartmentsPage({
  searchParams
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePermission("department.read");
  const canWrite = (await getUserPermissions()).has("department.write");
  const sp = await searchParams;

  const { editId, errorCode, isNew, savedMessage } = parseCrudParams(sp, {
    "1": "部门已保存",
    status: "部门状态已更新"
  });

  const [departments, editing] = await Promise.all([
    listDepartments(),
    editId ? getDepartmentById(editId) : Promise.resolve(null)
  ]);

  const values = {
    code: formField(sp, "code", editing?.code),
    name: formField(sp, "name", editing?.name),
    sort: formField(sp, "sort_order", editing ? String(editing.sort_order) : "100"),
    notes: formField(sp, "notes", editing?.notes)
  };

  return (
    <>
      <PageHeader
        title="部门管理"
        description="区域部门是全系统可管理的筛选维度：司机/车辆归属、账号的数据范围、工资规则分桶都挂在这里。停用 = 该部门从所有筛选与下拉消失（数据与历史不动）。"
        actions={canWrite ? (
          <Link className="button button-quiet" href="/dashboard/departments?new=1">新增部门</Link>
        ) : undefined}
      />
      {savedMessage && <FlashToast message={savedMessage} param="saved" />}

      <section aria-label="部门名单">
        <LedgerPanel>
          <DepartmentsTable
            departments={departments}
            canWrite={canWrite}
            empty="还没有部门。点右上角新增第一个部门。"
          />
        </LedgerPanel>
      </section>

      <ModalShell
        open={canWrite && (isNew || Boolean(editing) || Boolean(errorCode))}
        closeHref="/dashboard/departments"
        title={editing ? `编辑 ${editing.code}` : "新增部门"}
      >
        <form action={saveDepartment} aria-label="部门登记卡">
          <input type="hidden" name="id" value={editing?.id ?? ""} />
          <FormError message={errorCode ? ERROR_MESSAGES[errorCode] : undefined} />
          <FormGrid>
            <TextField
              label="代号"
              name="code"
              required
              placeholder="如 CA / SAV / PA / LA"
              defaultValue={values.code}
              maxLength={16}
            />
            <TextField label="名称" name="name" placeholder="如 加州本部车队（默认代号的中文全称）" defaultValue={values.name} maxLength={60} />
            <NumberField label="排序（小的靠前）" name="sort_order" min={0} step={1} defaultValue={values.sort} />
            <TextareaField label="备注" name="notes" placeholder="如 区域说明、结算口径" defaultValue={values.notes} />
          </FormGrid>
          <SubmitButton>{editing ? "保存修改" : "登记部门"}</SubmitButton>
        </form>
      </ModalShell>
    </>
  );
}