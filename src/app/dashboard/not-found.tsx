import Link from "next/link";

/**
 * Dashboard-framed 404: a bad deep link (e.g. an unknown driver id) or an
 * unmatched /dashboard/* URL renders inside the shell instead of ejecting
 * the user to the standalone root 404 page.
 */
export default function DashboardNotFound() {
  return (
    <div className="error-boundary" role="alert">
      <h2>页面不存在</h2>
      <p>这一页不存在，或已被移动到其他章节。</p>
      <Link className="button button-dark" href="/dashboard">返回录入行程</Link>
    </div>
  );
}
