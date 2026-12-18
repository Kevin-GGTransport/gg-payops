"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import {
  hasPermission,
  requirePermission,
  getLinkedDriverId,
  getUserDepartmentIds
} from "@/lib/permissions";
import { syncStatements, syncStatementsInTx } from "@/lib/statements";
import { fuelSubsidyRateForDriver } from "@/lib/queries/wage-rules";
import { str } from "@/lib/action-helpers";

function revalidateStatementViews() {
  revalidatePath("/dashboard/payroll");
  revalidatePath("/dashboard/trips");
  revalidatePath("/dashboard");
}

/**
 * Mark one statement checked (核对): a checked sheet keeps tracking the live
 * trips - no numbers freeze and no snapshot is taken here. The final sync
 * only guards against a race so the flip lands on current aggregates.
 * One-way: there is no un-verify.
 */
export async function verifyStatement(formData: FormData) {
  await requirePermission("payroll.write");

  const id = str(formData, "id");
  const returnTo = str(formData, "return_to");
  if (!id) redirect("/dashboard/payroll");

  const rows = await prisma.$queryRaw<
    Array<{ driver_id: string; period_start: string; department_id: string | null }>
  >`
    SELECT s.driver_id::text, to_char(s.period_start, 'YYYY-MM-DD') AS period_start,
           d.department_id::text AS department_id
    FROM pay.payroll_statements s
    JOIN ops.drivers d ON d.id = s.driver_id
    WHERE s.id = ${id}::bigint AND s.status = 'DRAFT'
    LIMIT 1
  `;
  const target = rows[0];
  if (target) {
    // Department scope: scoped accounts only verify their own departments
    const scopeDeptIds = await getUserDepartmentIds();
    if (
      scopeDeptIds !== null &&
      (target.department_id === null || !scopeDeptIds.includes(target.department_id))
    ) {
      redirect("/dashboard/forbidden");
    }
    // Sync + flip in ONE transaction: the comment above guards against the
    // race, and sharing the transaction removes it entirely (a concurrent
    // flip mid-sync rolls back with the sync)
    await prisma.$transaction(
      async tx => {
        await syncStatementsInTx(tx, [
          { driverId: target.driver_id, periodStart: target.period_start }
        ]);
        await tx.$executeRaw`
          UPDATE pay.payroll_statements
          SET status = 'VERIFIED', edited_after_verify = false, updated_at = now()
          WHERE id = ${id}::bigint AND status = 'DRAFT'
        `;
      },
      { timeout: 30_000 }
    );
  }

  revalidateStatementViews();
  redirect(returnTo || "/dashboard/payroll");
}

/**
 * Driver confirmation (DONE) is the archive step: the flip and the snapshot
 * land atomically - the same UPDATE freezes the numbers AND captures the
 * period's whole editable leg set (settlement attribution included) plus the
 * then fuel_detail, so the detail sheet can later diff cell-by-cell. Only a
 * VERIFIED sheet can advance (verification stays the required first step).
 * While DONE the sheet is read-only (edits are refused server-side); the
 * only door back to editable is reopenStatement, and re-confirming through
 * it rewrites the snapshot.
 */
export async function confirmDriverStatement(formData: FormData) {
  await requirePermission("payroll.confirm");

  const id = str(formData, "id");
  const returnTo = str(formData, "return_to");
  if (!id) redirect("/dashboard/payroll");

  // Driver-scoped accounts may only confirm their own sheet (scope applies
  // whenever the account is linked to a driver profile, whatever its roles);
  // department-scoped accounts only their granted departments'
  const linked = await getLinkedDriverId();
  const scopeDeptIds = await getUserDepartmentIds();
  if (linked !== null || scopeDeptIds !== null) {
    const owners = await prisma.$queryRaw<
      Array<{ driver_id: string; department_id: string | null }>
    >`
      SELECT s.driver_id::text, d.department_id::text AS department_id
      FROM pay.payroll_statements s
      JOIN ops.drivers d ON d.id = s.driver_id
      WHERE s.id = ${id}::bigint LIMIT 1
    `;
    const owner = owners[0];
    if (owner && linked !== null && owner.driver_id !== linked) {
      redirect("/dashboard/forbidden");
    }
    if (
      owner &&
      scopeDeptIds !== null &&
      (owner.department_id === null || !scopeDeptIds.includes(owner.department_id))
    ) {
      redirect("/dashboard/forbidden");
    }
  }

  await prisma.$executeRaw`
    UPDATE pay.payroll_statements s
    SET status = 'DONE', edited_after_verify = false, updated_at = now(),
        verify_snapshot = (
          SELECT jsonb_build_object(
            'legs', COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'id', t.id::text,
                'trip_date', to_char(t.trip_date, 'YYYY-MM-DD'),
                'operation', t.operation,
                'load_no', t.load_no,
                'from_code', f.code,
                'to_code', o.code,
                'miles', to_char(t.miles, 'FM999999990.00'),
                'fuel_gallons', to_char(t.fuel_gallons, 'FM999999990.000'),
                'pay_amount', to_char(t.pay_amount, 'FM999999990.00'),
                'notes', t.notes
              ) ORDER BY t.trip_date, t.sort_order NULLS LAST, t.id)
              FROM pay.trips t
              LEFT JOIN ops.locations f ON f.id = t.from_location_id
              LEFT JOIN ops.locations o ON o.id = t.to_location_id
              WHERE t.driver_id = s.driver_id
                AND COALESCE(t.settle_date, t.trip_date) >= s.period_start
                AND COALESCE(t.settle_date, t.trip_date) <= s.period_end
            ), '[]'::jsonb),
            'fuel', s.fuel_detail,
            'subsidies', jsonb_build_object(
              'weekend', s.total_weekend_subsidy,
              'unload', s.total_unload_subsidy,
              'attendance', s.total_attendance_subsidy
            ),
            'dayMarks', COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'date', to_char(m.day_date, 'YYYY-MM-DD'),
                'fullAttendance', m.full_attendance
              ) ORDER BY m.day_date)
              FROM pay.statement_day_marks m
              WHERE m.statement_id = s.id
            ), '[]'::jsonb)
          )
        )
    WHERE s.id = ${id}::bigint AND s.status = 'VERIFIED'
  `;

  revalidateStatementViews();
  redirect(returnTo || "/dashboard/payroll");
}

/**
 * Reopen a driver-confirmed (DONE) statement back to editable (VERIFIED):
 * the flip restores live tracking and the read-only guards lift, so fixes
 * and late additions fold into the live numbers; the sheet freezes again
 * only on the next driver confirmation, which rewrites the snapshot (the
 * previous one is replaced - no history is kept). Flipping BEFORE the sync
 * keeps the DONE flag-arm out of the way; the flag resets on reopen (the
 * archived-diff machinery no longer applies to a live sheet).
 */
export async function reopenStatement(formData: FormData) {
  await requirePermission("payroll.confirm");

  const id = str(formData, "id");
  const returnTo = str(formData, "return_to");
  if (!id) redirect("/dashboard/payroll");

  // Reopening is a clerk-side correction (the driver confirmation itself is
  // the driver-facing step); driver-scoped accounts never reopen
  const linked = await getLinkedDriverId();
  if (linked !== null) {
    redirect("/dashboard/forbidden");
  }

  const rows = await prisma.$queryRaw<
    Array<{ driver_id: string; period_start: string; department_id: string | null }>
  >`
    SELECT s.driver_id::text, to_char(s.period_start, 'YYYY-MM-DD') AS period_start,
           d.department_id::text AS department_id
    FROM pay.payroll_statements s
    JOIN ops.drivers d ON d.id = s.driver_id
    WHERE s.id = ${id}::bigint AND s.status = 'DONE'
    LIMIT 1
  `;
  const target = rows[0];
  if (target) {
    // Department scope: scoped accounts only reopen their own departments
    const scopeDeptIds = await getUserDepartmentIds();
    if (
      scopeDeptIds !== null &&
      (target.department_id === null || !scopeDeptIds.includes(target.department_id))
    ) {
      redirect("/dashboard/forbidden");
    }
    await prisma.$transaction(
      async tx => {
        const flipped = await tx.$executeRaw`
          UPDATE pay.payroll_statements
          SET status = 'VERIFIED', edited_after_verify = false, updated_at = now()
          WHERE id = ${id}::bigint AND status = 'DONE'
        `;
        if (flipped > 0) {
          await syncStatementsInTx(tx, [
            { driverId: target.driver_id, periodStart: target.period_start }
          ]);
        }
      },
      { timeout: 30_000 }
    );
  }

  revalidateStatementViews();
  redirect(returnTo || "/dashboard/payroll");
}

/** Why a copy was refused; the dialog maps these to Chinese messages */
export type CopyErrorCode =
  | "bad_request"
  | "forbidden"
  | "no_trips"
  | "source_not_found"
  | "target_same"
  | "target_missing"
  | "target_verified"
  | "target_has_trips";

/**
 * Duplicate one statement's whole leg set onto another driver, whatever its
 * lifecycle status (DRAFT, VERIFIED or DONE - the copy reads the live trips,
 * so a DONE sheet copies its current ledger rows, not the frozen snapshot).
 * Dates, operations, loads, endpoints, miles and pay_amount are copied
 * verbatim (manual price overrides and package structures survive); only the
 * identity columns are rewritten - driver_id/driver_name to the target,
 * truck_snapshot to the picked truck - and fuel subsidy is re-derived for the
 * TARGET's type at the current ACTIVE rate (same snapshot-at-write rule as
 * entry, never copied: an owner target earns the subsidy, a driver target
 * does not).
 * Custom fees (like fuel_detail) never ride the copy - they are the driver's
 * personal settlement adjustments, not work records.
 * Source trips stay untouched - this is a copy, not a move.
 *
 * All guards run inside one transaction. The target driver row is locked
 * FOR UPDATE first, which serializes concurrent copies onto the same target
 * (the second one then sees the first's trips and refuses); the target
 * statement row lock fences a verify racing this copy - inserting into a just-
 * verified statement would only set the permanent red flag, so it is blocked
 * instead. On success the target statement is synced (draft recomputed) and
 * the browser lands on the target's detail sheet.
 */
export async function copyStatement(
  formData: FormData
): Promise<{ ok: false; code: CopyErrorCode } | undefined> {
  await requireUser();
  // Return-value action: no redirect, the dialog maps the code to Chinese
  if (!(await hasPermission("payroll.write"))) {
    return { ok: false, code: "forbidden" };
  }

  const id = str(formData, "id");
  const targetDriverId = str(formData, "target_driver_id");
  const targetTruckId = str(formData, "target_truck_id");
  if (!id || !targetDriverId) return { ok: false, code: "bad_request" };

  // Department scope: BOTH the source sheet's driver and the copy target must
  // sit inside the account's grants (unassigned = global-only)
  const scopeDeptIds = await getUserDepartmentIds();
  if (scopeDeptIds !== null) {
    const deptRows = await prisma.$queryRaw<
      Array<{ department_id: string | null }>
    >`
      SELECT d.department_id::text AS department_id
      FROM ops.drivers d
      WHERE d.id = ${targetDriverId}::bigint
         OR d.id = (SELECT driver_id FROM pay.payroll_statements WHERE id = ${id}::bigint)
    `;
    const allowed =
      deptRows.length > 0 &&
      deptRows.every(r => r.department_id !== null && scopeDeptIds.includes(r.department_id));
    if (!allowed) return { ok: false, code: "forbidden" };
  }

  // Owner fuel subsidy rate follows the TARGET driver's department's ACTIVE
  // version server-side, same snapshot-at-write rule as entry
  const fuelSubsidyRate = await fuelSubsidyRateForDriver(targetDriverId);

  type CopyGuard = { code: CopyErrorCode };
  type CopyDone = { periodStart: string };

  const result: CopyGuard | CopyDone = await prisma.$transaction(async tx => {
    const sources = await tx.$queryRaw<
      Array<{ driver_id: string; period_start: string; period_end: string }>
    >`
      SELECT driver_id::text,
             to_char(period_start, 'YYYY-MM-DD') AS period_start,
             to_char(period_end, 'YYYY-MM-DD') AS period_end
      FROM pay.payroll_statements
      WHERE id = ${id}::bigint
        AND status IN ('DRAFT', 'VERIFIED', 'DONE')
      LIMIT 1
    `;
    const source = sources[0];
    if (!source) return { code: "source_not_found" as const };
    if (source.driver_id === targetDriverId) return { code: "target_same" as const };

    // Lock the target driver row: the serialization point for copies onto the
    // same target (the statement row may not exist yet, trips have no lockable
    // "nothing" to grab). Inactive drivers still show old statements, so being
    // stricter than the picker here is intentional.
    const targets = await tx.$queryRaw<
      Array<{ full_name: string; driver_type: string }>
    >`
      SELECT full_name, driver_type::text AS driver_type
      FROM ops.drivers
      WHERE id = ${targetDriverId}::bigint AND status = 'ACTIVE'
      LIMIT 1
      FOR UPDATE
    `;
    const target = targets[0];
    if (!target) return { code: "target_missing" as const };

    // If the target already has a statement, lock its row and require DRAFT -
    // copying is a draft-sheet operation (a checked sheet stays the clerk's
    // own to edit; an archived one must never take new work)
    const existing = await tx.$queryRaw<Array<{ status: string }>>`
      SELECT status::text AS status
      FROM pay.payroll_statements
      WHERE driver_id = ${targetDriverId}::bigint
        AND period_start = ${source.period_start}::date
      FOR UPDATE
    `;
    if (existing[0] && existing[0].status !== "DRAFT") {
      return { code: "target_verified" as const };
    }

    // The target must be a clean slate for the period - appending would double
    // the same work on two pay sheets
    const counts = await tx.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*) AS count FROM pay.trips
      WHERE driver_id = ${targetDriverId}::bigint
        AND COALESCE(settle_date, trip_date) >= ${source.period_start}::date
        AND COALESCE(settle_date, trip_date) <= ${source.period_end}::date
    `;
    if (Number(counts[0]?.count ?? 0) > 0) return { code: "target_has_trips" as const };

    // Truck snapshot: the picked truck's full record, frozen (entry-time
    // pattern); an unknown or deactivated truck simply stores no snapshot
    let truckSnapshot: string | null = null;
    if (targetTruckId) {
      const trucks = await tx.$queryRaw<
        Array<{
          truck_code: string;
          plate_no: string | null;
          truck_type: string | null;
          capacity_note: string | null;
        }>
      >`
        SELECT truck_code, plate_no, truck_type, capacity_note
        FROM ops.trucks
        WHERE id = ${targetTruckId}::bigint AND status = 'ACTIVE'
        LIMIT 1
      `;
      const truck = trucks[0];
      if (truck) {
        truckSnapshot = JSON.stringify({
          truck_id: targetTruckId,
          truck_code: truck.truck_code,
          plate_no: truck.plate_no,
          truck_type: truck.truck_type,
          capacity_note: truck.capacity_note
        });
      }
    }

    const inserted = await tx.$executeRaw`
      INSERT INTO pay.trips(driver_id, trip_date, operation, load_no,
        from_location_id, to_location_id, miles, fuel_gallons, pay_amount, fuel_subsidy, notes,
        driver_name, truck_snapshot, package_id, package_note, settle_date, sort_order)
      SELECT ${targetDriverId}::bigint, t.trip_date, t.operation, t.load_no,
             t.from_location_id, t.to_location_id, t.miles, t.fuel_gallons, t.pay_amount,
             CASE WHEN ${target.driver_type} = 'OWNER'
                  THEN round(t.miles * ${fuelSubsidyRate}::numeric, 2)
                  ELSE 0 END,
             t.notes, ${target.full_name}, ${truckSnapshot}::jsonb,
             t.package_id, t.package_note, t.settle_date, t.sort_order
      FROM pay.trips t
      WHERE t.driver_id = ${source.driver_id}::bigint
        AND COALESCE(t.settle_date, t.trip_date) >= ${source.period_start}::date
        AND COALESCE(t.settle_date, t.trip_date) <= ${source.period_end}::date
    `;
    if (inserted === 0) return { code: "no_trips" as const };
    return { periodStart: source.period_start };
  });

  if ("code" in result) return { ok: false, code: result.code };

  // Only the target needs syncing - the source's trips did not change. Drafts
  // always track the live ledger, so this creates the target statement if the
  // driver had none and recomputes it otherwise.
  await syncStatements([{ driverId: targetDriverId, periodStart: result.periodStart }]);

  revalidateStatementViews();
  redirect(`/dashboard/trips/${targetDriverId}?period=${result.periodStart}`);
}

/** Why a truck change was refused; the dialog maps these to Chinese messages */
export type ChangeTruckErrorCode =
  | "bad_request"
  | "forbidden"
  | "statement_missing"
  | "truck_missing"
  | "no_trips";

/**
 * Re-stamp one statement's whole period onto a different truck: every leg's
 * truck_snapshot is replaced with the picked truck's full record (entry-time
 * pattern); dates, amounts and package structures stay exactly as stored.
 * Unlike the copy this is allowed on VERIFIED sheets too - a wrong truck is a
 * bookkeeping fix, not a pay change - so syncStatements only raises the
 * permanent red flag there, and the frozen sheets' trucks annotation is
 * refreshed separately below (money stays frozen) so the list column and the
 * export banner show the truck that actually hauled.
 *
 * The statement row is locked FOR UPDATE first, the same serialization point
 * the copy uses, so a verify or copy racing this rewrite lands strictly
 * before or after it - never interleaved.
 */
export async function changeStatementTruck(
  formData: FormData
): Promise<{ ok: false; code: ChangeTruckErrorCode } | undefined> {
  await requireUser();
  // Return-value action: no redirect, the dialog maps the code to Chinese
  if (!(await hasPermission("payroll.write"))) {
    return { ok: false, code: "forbidden" };
  }

  const id = str(formData, "id");
  const targetTruckId = str(formData, "target_truck_id");
  const returnTo = str(formData, "return_to");
  if (!id || !targetTruckId) return { ok: false, code: "bad_request" };

  // Department scope: the sheet's driver must sit inside the grants
  const truckScopeDeptIds = await getUserDepartmentIds();
  if (truckScopeDeptIds !== null) {
    const deptRows = await prisma.$queryRaw<
      Array<{ department_id: string | null }>
    >`
      SELECT d.department_id::text AS department_id
      FROM pay.payroll_statements s
      JOIN ops.drivers d ON d.id = s.driver_id
      WHERE s.id = ${id}::bigint
      LIMIT 1
    `;
    const dept = deptRows[0]?.department_id ?? null;
    if (dept === null || !truckScopeDeptIds.includes(dept)) {
      return { ok: false, code: "forbidden" };
    }
  }

  type Guard = { code: ChangeTruckErrorCode };
  type Done = { driverId: string; periodStart: string; periodEnd: string };

  const result: Guard | Done = await prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<
      Array<{ driver_id: string; period_start: string; period_end: string }>
    >`
      SELECT driver_id::text,
             to_char(period_start, 'YYYY-MM-DD') AS period_start,
             to_char(period_end, 'YYYY-MM-DD') AS period_end
      FROM pay.payroll_statements
      WHERE id = ${id}::bigint
      FOR UPDATE
    `;
    const statement = rows[0];
    if (!statement) return { code: "statement_missing" as const };

    // Truck snapshot: the picked truck's full record, frozen (entry-time
    // pattern); an unknown or deactivated truck refuses the change
    const trucks = await tx.$queryRaw<
      Array<{
        truck_code: string;
        plate_no: string | null;
        truck_type: string | null;
        capacity_note: string | null;
      }>
    >`
      SELECT truck_code, plate_no, truck_type, capacity_note
      FROM ops.trucks
      WHERE id = ${targetTruckId}::bigint AND status = 'ACTIVE'
      LIMIT 1
    `;
    const truck = trucks[0];
    if (!truck) return { code: "truck_missing" as const };
    const truckSnapshot = JSON.stringify({
      truck_id: targetTruckId,
      truck_code: truck.truck_code,
      plate_no: truck.plate_no,
      truck_type: truck.truck_type,
      capacity_note: truck.capacity_note
    });

    const updated = await tx.$executeRaw`
      UPDATE pay.trips
      SET truck_snapshot = ${truckSnapshot}::jsonb, updated_at = now()
      WHERE driver_id = ${statement.driver_id}::bigint
        AND COALESCE(settle_date, trip_date) >= ${statement.period_start}::date
        AND COALESCE(settle_date, trip_date) <= ${statement.period_end}::date
    `;
    if (updated === 0) return { code: "no_trips" as const };
    return {
      driverId: statement.driver_id,
      periodStart: statement.period_start,
      periodEnd: statement.period_end
    };
  });

  if ("code" in result) return { ok: false, code: result.code };

  // Drafts recompute in place (trucks included); VERIFIED/DONE only get the
  // red flag - which is why their frozen trucks annotation needs the extra
  // refresh. Sync + refresh share one transaction (same all-or-nothing unit
  // as the guard's own writes)
  await prisma.$transaction(
    async tx => {
      await syncStatementsInTx(tx, [
        { driverId: result.driverId, periodStart: result.periodStart }
      ]);
      await tx.$executeRaw`
        UPDATE pay.payroll_statements s
        SET trucks = COALESCE(agg.trucks, ''), updated_at = now()
        FROM (
          SELECT string_agg(DISTINCT t.truck_snapshot->>'truck_code', ', ' ORDER BY t.truck_snapshot->>'truck_code') AS trucks
          FROM pay.trips t
          WHERE t.driver_id = ${result.driverId}::bigint
            AND COALESCE(t.settle_date, t.trip_date) >= ${result.periodStart}::date
            AND COALESCE(t.settle_date, t.trip_date) <= ${result.periodEnd}::date
        ) agg
        WHERE s.driver_id = ${result.driverId}::bigint
          AND s.period_start = ${result.periodStart}::date
          AND s.status IN ('VERIFIED', 'DONE')
      `;
    },
    { timeout: 30_000 }
  );

  revalidateStatementViews();
  redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}saved=1`);
}
