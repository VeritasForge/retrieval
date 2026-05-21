"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(e.currentTarget);
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;
    const name = formData.get("name") as string;

    const res = await fetch("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, name }),
    });

    if (!res.ok) {
      const data = await res.json();
      setError(data.error || "회원가입에 실패했습니다");
      setLoading(false);
      return;
    }

    await signIn("credentials", { email, password, redirect: false });
    router.push("/");
  }

  return (
    <div className="retro-hero-bg flex min-h-[100dvh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <p className="text-xs tracking-[0.4em] text-muted-foreground uppercase">
            ▸ system : register
          </p>
          <h1 className="neon-text glitch-hover mt-3 text-3xl font-bold uppercase tracking-[0.18em]">
            Retrieval
          </h1>
          <p className="mt-2 text-xs tracking-widest text-muted-foreground">
            new user :: initialize node
          </p>
        </div>
        <Card className="crt-scanlines neon-glow-pink w-full ring-secondary/40">
          <CardHeader className="border-b border-secondary/30 pb-3">
            <CardTitle className="neon-text-pink text-center text-base uppercase tracking-[0.3em]">
              ▍ signup
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name" className="text-xs uppercase tracking-widest">
                  ›&nbsp;이름
                </Label>
                <Input id="name" name="name" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email" className="text-xs uppercase tracking-widest">
                  ›&nbsp;이메일
                </Label>
                <Input id="email" name="email" type="email" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password" className="text-xs uppercase tracking-widest">
                  ›&nbsp;비밀번호
                </Label>
                <Input id="password" name="password" type="password" required minLength={8} />
              </div>
              {error && (
                <p className="neon-text-pink text-xs uppercase tracking-wider">
                  ! {error}
                </p>
              )}
              <Button
                type="submit"
                className="neon-glow-pink w-full uppercase tracking-[0.2em]"
                disabled={loading}
              >
                {loading ? "▸▸ creating…" : "▸ initialize"}
              </Button>
            </form>
            <p className="mt-5 text-center text-xs uppercase tracking-widest text-muted-foreground">
              이미 계정이 있으신가요?{" "}
              <Link
                href="/login"
                className="text-primary underline decoration-primary/60 underline-offset-4 hover:text-secondary-foreground"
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
