"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OrDivider, SocialLoginButtons } from "@/components/auth/social-login-buttons";

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const fd = new FormData(e.currentTarget);
    const email = fd.get("email") as string;
    const password = fd.get("password") as string;
    const name = fd.get("name") as string;

    try {
      const res = await fetch("/api/auth/signup/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, name }),
      });

      if (res.status === 400) {
        setError("입력값을 확인해주세요");
        setLoading(false);
        return;
      }
      if (res.status === 403) {
        setError("요청이 거부되었습니다. 새로고침 후 다시 시도하세요");
        setLoading(false);
        return;
      }
      if (!res.ok) {
        setError("잠시 후 다시 시도해주세요");
        setLoading(false);
        return;
      }

      // 200 {ok:true} — enumeration 방지로 신규/기존 동일 응답. 무조건 verify로 진행.
      sessionStorage.setItem("signupEmail", email); // 비밀번호는 저장 X
      setLoading(false); // router.push 전 상태 정합성 — 전환 전 버튼 disabled 잔존 방지
      router.push("/signup/verify");
    } catch {
      setError("네트워크 오류. 다시 시도해주세요");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-[100dvh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <p className="text-xs text-muted-foreground">
            ▸ system : register
          </p>
          <h1 className="mt-3 text-5xl font-semibold tracking-tight">
            Retrieval
          </h1>
          <p className="mt-2 text-xs text-muted-foreground">
            new user :: initialize node
          </p>
        </div>
        <Card className="w-full">
          <CardHeader>
            <CardTitle className="text-center text-base">
              ▍ signup
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <SocialLoginButtons />
            <div className="my-4">
              <OrDivider />
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name" className="text-xs">
                  ›&nbsp;이름
                </Label>
                <Input id="name" name="name" required />
              </div>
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
                <Input id="password" name="password" type="password" required minLength={8} />
              </div>
              {error && (
                <p className="text-xs">
                  ! {error}
                </p>
              )}
              <Button
                type="submit"
                className="w-full"
                disabled={loading}
              >
                {loading ? "▸▸ creating…" : "▸ initialize"}
              </Button>
            </form>
            <p className="mt-5 text-center text-xs text-muted-foreground">
              이미 계정이 있으신가요?{" "}
              <Link
                href="/login"
                className="text-primary underline-offset-4 hover:underline"
              >
                로그인
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
