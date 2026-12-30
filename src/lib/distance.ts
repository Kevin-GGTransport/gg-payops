/** Response of GET /api/distance (the client-side consumer contract).
 *  source: "rule" = filled from a fixed-mileage rule (Google skipped);
 *  "measure" = Google Distance Matrix. Absent on legacy payloads. */
export type DistanceResponse = {
  miles: number | null;
  source?: "rule" | "measure";
};

/** Mileage provenance on the entry/edit surfaces. "idle" = no measurement in
 *  play: stored rows open on their saved miles and must not re-measure until
 *  the user actually picks a different endpoint pair. */
export type CalcStatus = "idle" | "loading" | "rule" | "auto" | "failed";
