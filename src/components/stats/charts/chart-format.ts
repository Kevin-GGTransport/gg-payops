/**
 * Compact value formatters for chart marks (tips, tick labels). Table
 * figures keep using lib/format's money()/miles() - these are the chart
 * twins for tight spaces. Text wears text tokens, never the series color.
 */

export function compactMi(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k mi` : `${Math.round(v)} mi`;
}

export function compactUsd(v: number): string {
  return v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${Math.round(v)}`;
}

/** Axis tick variant: no unit suffix, keeps ticks short */
export function tickCompact(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${Math.round(v)}`;
}

export function pct(v: number): string {
  return `${v.toFixed(1)}%`;
}

/** "2026-11-07" -> "11/7" for trend x labels */
export function mdOf(iso: string): string {
  return `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
}

/**
 * recharts formatter adapters: tooltip/label formatters receive
 * ValueType | undefined (or RenderableText), not plain numbers.
 */
export function chartMi(value: unknown): string {
  return compactMi(Number(value ?? 0));
}

export function chartUsd(value: unknown): string {
  return compactUsd(Number(value ?? 0));
}

export function chartPct(value: unknown): string {
  return pct(Number(value ?? 0));
}
