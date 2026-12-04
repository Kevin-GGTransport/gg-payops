import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { RecordStatus } from "@/lib/labels";

/** Roster row with both endpoint codes for display (locations joined regardless
 *  of status - a rule may reference a since-deactivated location) */
export type DistanceRuleRow = {
  id: string;
  from_location_id: string;
  to_location_id: string;
  from_code: string;
  from_name: string;
  to_code: string;
  to_name: string;
  miles: string;
  note: string | null;
  status: RecordStatus;
};

const SELECT_PAIR = Prisma.sql`
  SELECT r.id::text, r.from_location_id::text, r.to_location_id::text,
         fl.code AS from_code, fl.name AS from_name,
         tl.code AS to_code, tl.name AS to_name,
         r.miles::text AS miles, r.note, r.status::text AS status
  FROM ops.location_distance_rules r
  JOIN ops.locations fl ON fl.id = r.from_location_id
  JOIN ops.locations tl ON tl.id = r.to_location_id
`;

export async function listDistanceRules(filter: { q: string }) {
  const qPattern = `%${filter.q}%`;
  const qClause = filter.q
    ? Prisma.sql` AND (fl.code ILIKE ${qPattern} OR fl.name ILIKE ${qPattern}
                       OR tl.code ILIKE ${qPattern} OR tl.name ILIKE ${qPattern})`
    : Prisma.sql``;

  return prisma.$queryRaw<DistanceRuleRow[]>`
    ${SELECT_PAIR}
    WHERE 1 = 1 ${qClause}
    ORDER BY r.status = 'ACTIVE' DESC, fl.code, tl.code
  `;
}

export async function getDistanceRuleById(id: string) {
  const rows = await prisma.$queryRaw<DistanceRuleRow[]>`
    ${SELECT_PAIR}
    WHERE r.id = ${id}::bigint
    LIMIT 1
  `;
  return rows[0] ?? null;
}

/**
 * Entry-time lookup: the ACTIVE rule of the unordered pair, or null. The
 * LEAST/GREATEST predicates match uq_location_distance_rules_pair exactly,
 * so this is an index point-lookup.
 */
export async function findActiveDistanceMiles(locationA: string, locationB: string) {
  const rows = await prisma.$queryRaw<Array<{ miles: string }>>`
    SELECT miles::text AS miles
    FROM ops.location_distance_rules
    WHERE status = 'ACTIVE'
      AND LEAST(from_location_id, to_location_id) = LEAST(${locationA}::bigint, ${locationB}::bigint)
      AND GREATEST(from_location_id, to_location_id) = GREATEST(${locationA}::bigint, ${locationB}::bigint)
    LIMIT 1
  `;
  return rows[0] ?? null;
}
