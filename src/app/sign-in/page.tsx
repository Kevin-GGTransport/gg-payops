import { authenticate } from "@/app/actions";
import { SubmitButton } from "@/components/submit-button";
import { safeCallbackPath } from "@/lib/auth";

export default async function SignInPage({
  searchParams
}: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  const { error, callbackUrl } = await searchParams;
  // Post-login landing path: allowlisted same-app path only (absolute
  // same-app URLs from the middleware keep their path portion); rides the
  // form as a hidden field so wrong-password retries keep it too
  const backTo = safeCallbackPath(callbackUrl);

  return (
    <main className="auth-page">
      {/* Mobile brand on the navy canvas; the desktop card keeps its own
          navy head strip (each breakpoint hides the other's copy) */}
      <header className="auth-brand md:hidden">
        <span className="auth-mark" aria-hidden="true">G&amp;G</span>
        <div className="auth-title">
          <h1>G&amp;G PayOps</h1>
          <p>运输结算中心</p>
        </div>
      </header>

      <section className="auth-manifest" aria-label="值班登录">
        <header className="auth-head">
          <span className="auth-mark" aria-hidden="true">G&amp;G</span>
          <div className="auth-title">
            <h1>G&amp;G PayOps</h1>
            <p>运输结算中心</p>
          </div>
          <span className="auth-form" aria-hidden="true">GG·SIGN</span>
        </header>

        <div className="auth-body">
          {error ? (
            <p className="error" role="alert">
              {error === "missing"
                ? "请输入用户名和密码。"
                : error === "invalid"
                  ? "用户名或密码不正确。"
                  : "登录失败，请稍后重试。"}
            </p>
          ) : null}

          <form action={authenticate}>
            {backTo && <input type="hidden" name="callbackUrl" value={backTo} />}
            <div className="field">
              <label htmlFor="email">用户名 / 邮箱</label>
              <input id="email" name="email" type="text" autoComplete="username" required />
            </div>
            <div className="field">
              <label htmlFor="password">密码</label>
              <input id="password" name="password" type="password" autoComplete="current-password" required />
            </div>
            <SubmitButton className="button" pendingLabel="登录中…">登录</SubmitButton>
          </form>
        </div>

        <footer className="auth-foot">
          <span>核算周期 · 周六 ~ 周五</span>
          <span className="mono">DEL · LIVE · EMPTY · BOBTAIL</span>
        </footer>
      </section>

      {/* Mobile manifest footer: under the card, on the navy canvas */}
      <footer className="auth-meta md:hidden">
        <span>核算周期 · 周六 ~ 周五</span>
        <span className="mono">DEL · LIVE · EMPTY · BOBTAIL</span>
      </footer>
    </main>
  );
}
