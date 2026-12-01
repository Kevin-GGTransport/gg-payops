import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe auth config, shared by src/proxy.ts (route protection) and the
 * full setup in src/lib/auth.ts. Node-only providers (Prisma, bcrypt) are
 * added there, never here.
 */
export const authConfig = {
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  // The default session cookie is browser-session scoped: closing the browser
  // logged the clerk out mid-shift and their in-flight entry sheet died with
  // it. Persist it to match the 30-day JWT session maxAge. (Deep-merged with
  // the defaults, so httpOnly/sameSite/path/secure stay untouched.)
  cookies: {
    sessionToken: {
      options: { maxAge: 30 * 24 * 60 * 60 }
    }
  },
  pages: { signIn: "/sign-in" },
  providers: [],
  callbacks: {
    /** /dashboard/* requires a session; the proxy redirects to /sign-in otherwise */
    authorized({ auth, request }) {
      const onDashboard = request.nextUrl.pathname.startsWith("/dashboard");
      if (!onDashboard) return true;
      // Server actions carry the Next-Action header and guard themselves -
      // every dashboard action opens with requireUser/requirePermission,
      // whose redirect() to sign-in the action client follows properly.
      // A middleware redirect on an action POST instead breaks the action
      // protocol and surfaces as "An unexpected response was received from
      // the server", silently eating the submitted form.
      if (request.headers.get("next-action")) return true;
      return Boolean(auth?.user);
    }
  }
} satisfies NextAuthConfig;
