import { NextResponse, type NextRequest } from "next/server";
import { forbidApi } from "@/lib/permissions";
import { fullAddress } from "@/lib/format";
import { drivingMiles } from "@/lib/google-maps";
import { getLocationById } from "@/lib/queries/locations";
import { findActiveDistanceMiles } from "@/lib/queries/distance-rules";

/**
 * GET /api/distance?from=<endpoint>&to=<endpoint> -> { miles: number | null, source }
 * Endpoint protocol: "loc:<locationId>" for saved locations (geocoded via the
 * stored address) or "txt:<free text>" (typed as-is - a zip or address that
 * Google resolves directly). Map-picked text carries a "|geo:…" payload
 * suffix which is stripped before geocoding.
 * Fixed-mileage rules come first: when both endpoints are loc: picks with an
 * ACTIVE rule on the (unordered) pair, the rule miles is returned as
 * source:"rule" and Google is skipped entirely; otherwise the measured value
 * returns as source:"measure". Free-text endpoints never match a rule (same
 * semantics as wage price rules).
 */
async function resolveEndpoint(value: string): Promise<string> {
  if (value.startsWith("loc:")) {
    const id = value.slice(4);
    if (!/^\d+$/.test(id)) return "";
    const location = await getLocationById(id);
    return location ? fullAddress(location) : "";
  }
  if (value.startsWith("txt:")) {
    const text = value.slice(4);
    const at = text.indexOf("|geo:");
    return (at >= 0 ? text.slice(0, at) : text).trim();
  }
  return "";
}

/** "loc:<id>" -> the id, else null (txt:/malformed never match a rule) */
function locationIdOf(value: string): string | null {
  if (!value.startsWith("loc:")) return null;
  const id = value.slice(4);
  return /^\d+$/.test(id) ? id : null;
}

export async function GET(request: NextRequest) {
  // Entry-time helper: only accounts that may enter trips
  const denied = await forbidApi("trip.write");
  if (denied) return denied;

  const fromParam = request.nextUrl.searchParams.get("from")?.trim() ?? "";
  const toParam = request.nextUrl.searchParams.get("to")?.trim() ?? "";
  if (!fromParam || !toParam) {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  // Fixed-mileage rules first: a hit skips address resolution AND the Google
  // call (also saving API quota). Only dictionary picks can match - same
  // semantics as wage price rules for free-text endpoints.
  const fromLocId = locationIdOf(fromParam);
  const toLocId = locationIdOf(toParam);
  if (fromLocId && toLocId) {
    const rule = await findActiveDistanceMiles(fromLocId, toLocId);
    if (rule) {
      // Belt-and-suspenders round: the action layer validates integers, but
      // numeric(10,2) would accept a fraction written through raw SQL - ledger
      // as integers exactly like measured miles
      return NextResponse.json({ miles: Math.round(Number(rule.miles)), source: "rule" });
    }
  }

  const [origin, destination] = await Promise.all([resolveEndpoint(fromParam), resolveEndpoint(toParam)]);
  if (!origin || !destination) {
    return NextResponse.json({ error: "missing_address" }, { status: 422 });
  }

  // Miles are ledgered as integers: round the measured distance so both the
  // entry sheet and the detail editor display exactly what gets stored
  const rawMiles = await drivingMiles(origin, destination);
  const miles = rawMiles === null ? null : Math.round(rawMiles);
  return NextResponse.json({ miles, source: "measure" });
}
