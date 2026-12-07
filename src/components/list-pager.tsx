import Link from "next/link";

/** Page number window: list all when few pages, otherwise collapse to 1 ... current +/-1 ... last */
export function pageWindow(page: number, totalPages: number): Array<number | "…"> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const middle = [page - 1, page, page + 1].filter(p => p > 1 && p < totalPages);
  const items: Array<number | "…"> = [1];
  if (middle[0] !== undefined && middle[0] > 2) items.push("…");
  items.push(...middle);
  if (middle.length > 0 && middle[middle.length - 1] < totalPages - 1) items.push("…");
  items.push(totalPages);
  return items;
}

/** URL ?page= param → 1-based page number (garbage/absent → 1) */
export function parsePageParam(value: string | undefined) {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/** Shared list pager (trips ledger, payroll archive): prev/next arrows plus
 *  the collapsed page window. Renders nothing on single-page lists. */
export function ListPager({
  page,
  totalPages,
  href
}: {
  page: number;
  totalPages: number;
  href: (page: number) => string;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav className="pager" aria-label="分页">
      {page > 1 && (
        <Link href={href(page - 1)} aria-label="上一页">‹</Link>
      )}
      {pageWindow(page, totalPages).map((item, i) =>
        item === "…" ? (
          <span key={`gap-${i}`} className="pager-gap">…</span>
        ) : (
          <Link
            key={item}
            href={href(item)}
            {...(item === page ? { "aria-current": "page" as const, className: "on" } : {})}
          >
            {item}
          </Link>
        )
      )}
      {page < totalPages && (
        <Link href={href(page + 1)} aria-label="下一页">›</Link>
      )}
    </nav>
  );
}
