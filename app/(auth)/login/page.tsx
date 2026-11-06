"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { OrDivider, SocialLoginButtons } from "@/components/auth/social-login-buttons";
import { useLoginHints } from "@/lib/use-login-hints";

export default function LoginPage() {
  const router = useRouter();
  const { lastMethod, hasAuthError } = useLoginHints();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(e.currentTarget);
    const result = await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirect: false,
    });

    if (result?.error) {
      setError("이메일 또는 비밀번호가 올바르지 않습니다");
      setLoading(false);
      return;
    }

    router.push("/");
  }

  return (
    <div className="flex min-h-[100dvh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <p className="text-xs text-muted-foreground">
            ▸ system : access
          </p>
          <h1 className="mt-3 text-5xl font-semibold tracking-tight">
            Retrieval
          </h1>
          <p className="mt-2 text-xs text-muted-foreground">
            v1.0 // memory protocol online
          </p>
        </div>
        <Card className="w-full">
          <CardHeader>
            <CardTitle className="text-center text-lg font-semibold">
              ▍ login
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <SocialLoginButtons lastMethod={lastMethod} />
            {hasAuthError && (
              <p className="mt-3 text-xs">
                ! 카카오 로그인에 실패했습니다. 다시 시도해 주세요.
              </p>
            )}
            <div className="my-4">
              <OrDivider />
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-xs">
                  ›&nbsp;이메일
                </Label>
                <Input id="email" name="email" type="email" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password" className="text-xs">
                  ›&nbsp;비밀번호
                </Label>
                <Input id="password" name="password" type="password" required />
              </div>
              {error && (
                <p className="text-xs">
                  ! {error}
                </p>
              )}
              {/* 배지는 버튼 밖 형제로 둔다 — 버튼 이름(enter)을 오염시키지 않기 위함 */}
              <div className="relative">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={loading}
                >
                  {loading ? "▸▸ connecting…" : "▸ enter"}
                </Button>
                {lastMethod === "email" && (
                  <Badge className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">
                    최근 사용
                  </Badge>
                )}
              </div>
            </form>
            <p className="mt-5 text-center text-xs text-muted-foreground">
              계정이 없으신가요?{" "}
              <Link
                href="/signup"
                className="text-primary underline-offset-4 hover:underline"
              >
                회원가입
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
