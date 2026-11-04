"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

// 카카오 첫 로그인 직후(가입 대기 세션) 서비스에서 쓸 이름을 받는 화면.
export default function SocialSignupPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const name = new FormData(e.currentTarget).get("name") as string;

    try {
      const res = await fetch("/api/auth/signup/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });

      if (!res.ok) {
        setError("이름을 저장하지 못했습니다. 잠시 후 다시 시도해주세요");
        setLoading(false);
        return;
      }

      router.push("/");
    } catch {
      setError("네트워크 오류. 다시 시도해주세요");
      setLoading(false);
    }
  }

  return (
    <div className="retro-hero-bg flex min-h-[100dvh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <p className="text-xs tracking-[0.4em] text-muted-foreground uppercase">
            ▸ system : identify
          </p>
          <h1 className="neon-text glitch-hover mt-3 text-3xl font-bold uppercase tracking-[0.18em]">
            Retrieval
          </h1>
        </div>
        <Card className="crt-scanlines neon-glow w-full ring-primary/40">
          <CardHeader className="border-b border-primary/20 pb-3">
            <CardTitle className="text-center text-base uppercase tracking-[0.3em] text-primary">
              ▍ name
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <p className="mb-4 text-xs tracking-wider text-muted-foreground">
              카카오 계정 확인이 끝났습니다. 서비스에서 사용할 이름을 입력하세요.
            </p>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name" className="text-xs uppercase tracking-widest">
                  ›&nbsp;이름
                </Label>
                <Input id="name" name="name" required maxLength={50} />
              </div>
              {error && (
                <p className="neon-text-pink text-xs uppercase tracking-wider">
                  ! {error}
                </p>
              )}
              <Button
                type="submit"
                className="neon-glow w-full uppercase tracking-[0.2em]"
                disabled={loading}
              >
                {loading ? "▸▸ saving…" : "▸ confirm"}
              </Button>
            </form>
            <div className="mt-5 text-center">
              <Button
                type="button"
                variant="link"
                onClick={() => signOut({ callbackUrl: "/login" })}
              >
                다른 방법으로 로그인
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
