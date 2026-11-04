import { DefaultSession } from "next-auth";
import type { SocialProviderId } from "@/lib/social-providers";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
    } & DefaultSession["user"];
    // 소셜 첫 로그인 후 이름 입력 전(계정 미생성) 상태. 회원번호는 노출하지 않고 플래그만 둔다.
    pendingSocialSignup?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    // 소셜 첫 로그인 후 계정 생성 전까지 토큰(HttpOnly 쿠키)에만 보관하는 식별자
    pendingSocial?: {
      provider: SocialProviderId;
      providerAccountId: string;
    };
  }
}
