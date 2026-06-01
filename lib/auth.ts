import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { verifyCredentials } from "@/lib/auth-credentials";
import { jwtCallback, sessionCallback } from "@/lib/auth-callbacks";
import { SESSION_MAX_AGE } from "@/lib/auth-session";

/* v8 ignore start -- NextAuth() 호출 래퍼는 라이브러리 glue (검증/콜백 로직은 lib/auth-credentials.ts, lib/auth-callbacks.ts로 추출되어 단위 테스트됨) */
export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      async authorize(credentials) {
        const email = credentials.email as string;
        const password = credentials.password as string;
        return verifyCredentials(email, password);
      },
    }),
  ],
  session: { strategy: "jwt", maxAge: SESSION_MAX_AGE },
  callbacks: {
    jwt: jwtCallback,
    session: sessionCallback,
  },
  pages: {
    signIn: "/login",
  },
});
/* v8 ignore stop */
