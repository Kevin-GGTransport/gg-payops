import { notFound } from "next/navigation";

/**
 * Catch-all under /dashboard: unmatched URLs used to fall through to the
 * root 404 (a standalone page outside the app shell). Routing them into
 * notFound() here makes the nearest not-found boundary the dashboard one,
 * so the user stays inside the shell with the sidebar intact.
 */
export default function DashboardCatchAll() {
  notFound();
}
