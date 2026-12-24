/**
 * Server-side sanity bounds for entry batch sizes.
 *
 * These are NOT business limits - real entry is effectively unbounded; the
 * bounds only exist so a tampered row-count (a hidden form input) cannot turn
 * the parse loop into a CPU spin, and so one batch's multi-row INSERT stays
 * under PostgreSQL's 65 535 bind-parameter ceiling (~17 params per trip row,
 * hard-fails around 3.8k rows). Any real sheet fits with an order of
 * magnitude to spare; there is deliberately no per-submission business cap.
 */

/** Trip rows one driver group (one entry tab) may carry in one submit */
export const ROWS_PER_GROUP_MAX = 2000;
/** Trip rows the whole sheet (all tabs) may carry in one submit */
export const ROWS_PER_SUBMIT_MAX = 3000;
/** Driver groups (tabs) one submit may carry */
export const GROUPS_PER_SUBMIT_MAX = 50;
/** Fuel-by-state rows per group (the USPS dictionary tops out at 51 states) */
export const FUEL_ROWS_MAX = 200;
/** Custom-fee rows per group */
export const FEE_ROWS_MAX = 200;
