/**
 * Local draft persistence for the trip-entry sheet.
 *
 * The entry form keeps every value in per-row React state fed by named form
 * fields, so the cheapest reliable snapshot is the DOM itself: every group
 * (driver/truck + N rows) exposes hidden inputs under positional names
 * (g_<group>_driver_id, g_<g>_row_<i>_<field>), exactly what the server action
 * reads. Restoring replays them through the same one-shot defaults channel
 * the photo import and validation refills use.
 */

// Shared sanity bounds (not business caps): mirror the server guards so a
// corrupted draft can't balloon the form, while never truncating a real sheet
import {
  GROUPS_PER_SUBMIT_MAX as MAX_GROUPS,
  ROWS_PER_GROUP_MAX as MAX_ROWS_PER_GROUP,
  FUEL_ROWS_MAX as MAX_FUEL_ROWS_PER_GROUP,
  FEE_ROWS_MAX as MAX_FEE_ROWS_PER_GROUP
} from "@/lib/entry-limits";

const DRAFT_KEY = "payops.entry.draft.v1";

export type DraftRow = {
  trip_date?: string;
  operation: string;
  from: string;
  to: string;
  load_no: string;
  miles: string;
  /** Only kept for hand-edited wages (data-manual-pay rows); auto-priced rows restore empty and recalc */
  pay_amount: string;
  notes: string;
};

/** One fuel-by-state row of a group's fuel section (weekly rollup) */
export type DraftFuelRow = {
  state: string;
  gallons: string;
  miles: string;
  amount: string;
  note: string;
};

/** One custom-fee row of a group's fee section (amount ADDS to the payout) */
export type DraftFeeRow = {
  label: string;
  amount: string;
  miles: string;
  note: string;
};

export type DraftGroup = {
  driverId: string;
  truckId: string;
  rows: DraftRow[];
  /** Serialized group pkg state (计价 mode + manual package amounts); opaque here */
  pkg?: string;
  /** Fuel-section rows with any content (pure data - no carry semantics) */
  fuelRows: DraftFuelRow[];
  /** Fee-section rows with any content; absent on pre-fee drafts = empty */
  feeRows?: DraftFeeRow[];
};

export type EntryDraft = {
  v: 1;
  /** 0-based open tab */
  activeIndex: number;
  /** Pay-period cover (ISO start date) */
  periodStart: string;
  groups: DraftGroup[];
};

/**
 * One pass over the form's controls into a name→element map. Every name the
 * draft reads is unique (positional g_<group>_row_<i>_<field> names; radio
 * groups never share a read name), so first-wins storage matches
 * namedItem() exactly - while replacing ~10 linear collection scans per row
 * (namedItem walks the collection per call; big sheets made the debounced
 * save quadratic) with one walk up front.
 */
function controlMap(form: HTMLFormElement): Map<string, HTMLInputElement | HTMLTextAreaElement> {
  const map = new Map<string, HTMLInputElement | HTMLTextAreaElement>();
  for (const el of form.elements) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (!map.has(el.name)) map.set(el.name, el);
    }
  }
  return map;
}

/** A row carries user content when anything beyond the auto-filled date is set */
function rowHasContent(row: DraftRow): boolean {
  return Boolean(row.to || row.from || row.load_no || row.notes || row.trip_date);
}

/**
 * Serialize the live entry form into a draft. Empty sheets (no driver, no
 * row content anywhere) return null so the caller drops the stored draft.
 */
export function collectDraftFromDOM(
  form: HTMLFormElement,
  meta: { activeIndex: number; periodStart: string }
): EntryDraft | null {
  const controls = controlMap(form);
  const field = (name: string): string => controls.get(name)?.value ?? "";
  const groupCount = Number.parseInt(field("group_count"), 10) || 0;
  const groups: DraftGroup[] = [];
  let anyContent = false;

  for (let g = 0; g < groupCount && g < MAX_GROUPS; g++) {
    const rowCount = Number.parseInt(field(`g_${g}_row_count`), 10) || 0;
    const rows: DraftRow[] = [];
    // Effective date of the row above: dropped echoes keep following it, so
    // comparisons run against this chain value, not the stored (maybe dropped)
    // previous row value
    let chainDate: string | undefined;
    for (let i = 0; i < rowCount && i < MAX_ROWS_PER_GROUP; i++) {
      const p = `g_${g}_row_${i}_`;
      const payInput = controls.get(`${p}pay_amount`);
      // Manual-wage marker lives on the hint inside the same row's <tr>
      const isManual = payInput
        ? Boolean(payInput.closest("tr")?.querySelector("[data-manual-pay]"))
        : false;
      const row: DraftRow = {
        trip_date: field(`${p}trip_date`),
        operation: field(`${p}operation`),
        from: field(`${p}from_location`),
        to: field(`${p}to_location`),
        load_no: field(`${p}load_no`),
        miles: field(`${p}miles`) || "0",
        pay_amount: isManual ? field(`${p}pay_amount`) : "",
        notes: field(`${p}notes`)
      };
      // Carried values must not survive as one-shot defaults: a restored row
      // treats a stored date/start as hand-set and stops following the leg
      // above. A row whose only content is a date matching the effective date
      // above (or a start matching the previous row's to) is a carry echo -
      // drop it so the restore re-derives it from the chain
      const prev = rows[rows.length - 1];
      if (prev) {
        const hasOwn = Boolean(row.to || row.load_no || row.notes);
        if (!hasOwn && row.trip_date && row.trip_date === chainDate) row.trip_date = undefined;
        if (!hasOwn && row.from && row.from === prev.to) row.from = "";
      }
      if (row.trip_date) chainDate = row.trip_date;
      if (rowHasContent(row)) anyContent = true;
      rows.push(row);
    }
    const driverId = field(`g_${g}_driver_id`);
    const truckId = field(`g_${g}_truck_id`);
    if (driverId || truckId) anyContent = true;
    // Fuel-section rows are plain named inputs under the same group prefix;
    // untouched reserve rows are dropped (restore reseeds the empty rows)
    const fuelRowCount =
      Number.parseInt(field(`g_${g}_fuel_row_count`), 10) || 0;
    const fuelRows: DraftFuelRow[] = [];
    for (let i = 0; i < fuelRowCount && i < MAX_FUEL_ROWS_PER_GROUP; i++) {
      const p = `g_${g}_fuel_row_${i}_`;
      const fuelRow: DraftFuelRow = {
        state: field(`${p}state_code`),
        gallons: field(`${p}gallons`),
        miles: field(`${p}miles`),
        amount: field(`${p}amount`),
        note: field(`${p}note`)
      };
      if (
        fuelRow.state ||
        fuelRow.gallons ||
        fuelRow.miles ||
        fuelRow.amount ||
        fuelRow.note
      ) {
        fuelRows.push(fuelRow);
      }
    }
    if (fuelRows.length > 0) anyContent = true;
    // Fee-section rows: same plain-named-inputs contract (kind rides the
    // picker's hidden input); untouched reserve rows drop out
    const feeRowCount =
      Number.parseInt(field(`g_${g}_fee_row_count`), 10) || 0;
    const feeRows: DraftFeeRow[] = [];
    for (let i = 0; i < feeRowCount && i < MAX_FEE_ROWS_PER_GROUP; i++) {
      const p = `g_${g}_fee_row_${i}_`;
      const feeRow: DraftFeeRow = {
        label: field(`${p}label`),
        amount: field(`${p}amount`),
        miles: field(`${p}miles`),
        note: field(`${p}note`)
      };
      if (feeRow.label || feeRow.amount || feeRow.miles || feeRow.note) {
        feeRows.push(feeRow);
      }
    }
    if (feeRows.length > 0) anyContent = true;
    const pkg = field(`g_${g}_pkg_state`);
    groups.push({ driverId, truckId, rows, pkg: pkg || undefined, fuelRows, feeRows });
  }

  if (!anyContent) return null;
  return {
    v: 1,
    activeIndex: Math.min(Math.max(meta.activeIndex, 0), Math.max(groups.length - 1, 0)),
    periodStart: meta.periodStart,
    groups
  };
}

export function writeEntryDraft(draft: EntryDraft | null) {
  try {
    if (!draft) window.localStorage.removeItem(DRAFT_KEY);
    else window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage unavailable (private mode / quota) - drafts stay session-only
  }
}

export function clearEntryDraft() {
  writeEntryDraft(null);
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** Read and validate the stored draft; anything malformed is dropped silently */
export function readEntryDraft(): EntryDraft | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const d = parsed as Record<string, unknown>;
    if (d.v !== 1 || !Array.isArray(d.groups)) return null;

    const groups: DraftGroup[] = (d.groups as unknown[]).slice(0, MAX_GROUPS).map(rawGroup => {
      const g = (rawGroup ?? {}) as Record<string, unknown>;
      const rawRows = Array.isArray(g.rows) ? (g.rows as unknown[]).slice(0, MAX_ROWS_PER_GROUP) : [];
      const rows: DraftRow[] = rawRows.map(rawRow => {
        const r = (rawRow ?? {}) as Record<string, unknown>;
        return {
          trip_date: str(r.trip_date),
          operation: str(r.operation),
          from: str(r.from),
          to: str(r.to),
          load_no: str(r.load_no),
          miles: str(r.miles) || "0",
          pay_amount: str(r.pay_amount),
          notes: str(r.notes)
        };
      });
      const rawFuel = Array.isArray(g.fuelRows) ? g.fuelRows : [];
      const fuelRows = rawFuel.slice(0, MAX_FUEL_ROWS_PER_GROUP).map(rawFuelRow => {
        const f = (rawFuelRow ?? {}) as Record<string, unknown>;
        return {
          state: str(f.state),
          gallons: str(f.gallons),
          miles: str(f.miles),
          amount: str(f.amount),
          note: str(f.note)
        };
      });
      // Pre-fee drafts carry no feeRows key; restore keeps them empty (the
      // section falls back to the driver's saved set, same as fuel)
      const rawFees = Array.isArray(g.feeRows) ? g.feeRows : [];
      const feeRows = rawFees.slice(0, MAX_FEE_ROWS_PER_GROUP).map(rawFeeRow => {
        const f = (rawFeeRow ?? {}) as Record<string, unknown>;
        return {
          label: str(f.label),
          amount: str(f.amount),
          miles: str(f.miles),
          note: str(f.note)
        };
      });
      return {
        driverId: str(g.driverId),
        truckId: str(g.truckId),
        rows,
        pkg: str(g.pkg) || undefined,
        fuelRows,
        feeRows
      };
    });

    if (groups.length === 0) return null;
    const activeIndex = Number(d.activeIndex);
    const periodStart = /^\d{4}-\d{2}-\d{2}$/.test(str(d.periodStart)) ? str(d.periodStart) : "";
    return {
      v: 1,
      activeIndex: Number.isInteger(activeIndex) ? Math.min(Math.max(activeIndex, 0), groups.length - 1) : 0,
      periodStart,
      groups
    };
  } catch {
    return null;
  }
}
