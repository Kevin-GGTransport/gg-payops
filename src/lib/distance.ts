/** Response of GET /api/distance (the client-side consumer contract).
 *  source: "rule" = filled from a fixed-mileage rule (Google skipped);
 *  "measure" = Google Distance Matrix. Absent on legacy payloads. */
export type DistanceResponse = {
  miles: number | null;
  source?: "rule" | "measure";
};

/** Mileage provenance on the entry/edit surfaces */
export type CalcStatus = "loading" | "rule" | "auto" | "failed";
