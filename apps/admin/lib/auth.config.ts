import type { NextAuthConfig } from 'next-auth';

// Edge-safe auth configuration for Next.js Middleware and proxy.
// Contains NO Node.js native modules, NO database drivers, and NO C++ addons.
export const authConfig: NextAuthConfig = {
  trustHost: true,
  providers: [], // Providers (e.g. Credentials) are added in auth.ts for Node.js runtime
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.permissions = user.permissions ?? [];
        token.accessToken = user.accessToken;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.accessToken = token.accessToken as string | undefined;
        session.user.role = token.role as string | undefined;
        session.user.permissions = (token.permissions as string[]) ?? [];
        if (typeof token.sub === 'string') {
          session.user.id = token.sub;
        }
      }
      return session;
    },
  },
  pages: { signIn: '/login' },
  session: {
    strategy: 'jwt',
    maxAge: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  cookies: {
    sessionToken: {
      name: 'denimisia-admin.session-token',
      options: { httpOnly: true, sameSite: 'lax', path: '/', secure: false },
    },
    csrfToken: {
      name: 'denimisia-admin.csrf-token',
      options: { httpOnly: true, sameSite: 'lax', path: '/', secure: false },
    },
    callbackUrl: {
      name: 'denimisia-admin.callback-url',
      options: { sameSite: 'lax', path: '/', secure: false },
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};
