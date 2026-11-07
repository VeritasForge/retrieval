"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { fetcher } from "@/lib/fetcher";
import { STRATEGIES_KEY } from "@/lib/dashboard-mutations";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useIsGuest } from "@/components/guest/guest-mode-provider";
import { GUEST_SM2_PLACEHOLDER_ID } from "@/lib/guest/api";

type Strategy = {
  id: string;
  name: string;
  type: "fixed" | "sm2";
  intervals: number[] | null;
  isDefault: boolean;
};

export default function StrategiesPage() {
  const { data: strategies = [], error, mutate: mutateStrategies } = useSWR<Strategy[]>(
    STRATEGIES_KEY,
    fetcher
  );
  const [editModal, setEditModal] = useState<{
    open: boolean;
    strategy?: Strategy;
  }>({ open: false });
  const isGuest = useIsGuest();
  const [form, setForm] = useState({ name: "", intervals: "" });

  function openCreate() {
    setForm({ name: "", intervals: "" });
    setEditModal({ open: true });
  }

  function openEdit(strat: Strategy) {
    setForm({
      name: strat.name,
      intervals: strat.intervals?.join(", ") ?? "",
    });
    setEditModal({ open: true, strategy: strat });
  }

  async function handleSave() {
    const intervals = form.intervals
      .split(",")
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !isNaN(n) && n > 0);

    const body = { name: form.name, intervals };

    if (editModal.strategy) {
      await apiFetch(`/api/strategies/${editModal.strategy.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } else {
      await apiFetch("/api/strategies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    }
    setEditModal({ open: false });
    mutateStrategies();
  }

  async function handleDelete(id: string) {
    await apiFetch(`/api/strategies/${id}`, { method: "DELETE" });
    mutateStrategies();
  }

  if (error) {
    return (
      <div className="text-destructive p-4">
        전략을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">전략</h1>
        {isGuest ? (
          <Link href="/join" className={buttonVariants({ size: "sm" })}>
            <Plus className="h-4 w-4 mr-1" />
            추가
          </Link>
        ) : (
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4 mr-1" />
            추가
          </Button>
        )}
      </div>

      <div className="space-y-2">
        {strategies.map((strat) =>
          isGuest && strat.id === GUEST_SM2_PLACEHOLDER_ID ? (
            <Card key={strat.id} aria-disabled="true" className="opacity-60">
              <CardContent className="p-4">
                <span className="font-medium">{strat.name}</span>
                <p className="text-sm text-muted-foreground mt-1">
                  난이도 기반 자동 간격 조절 ·{" "}
                  <Link href="/join" className="underline">
                    가입하면 쓸 수 있어요
                  </Link>
                </p>
              </CardContent>
            </Card>
          ) : (
          <Card key={strat.id}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{strat.name}</span>
                    {strat.isDefault && (
                      <Badge variant="secondary" className="text-xs">기본</Badge>
                    )}
                  </div>
                  <p className="text-sm text-muted-foreground mt-1">
                    {strat.type === "sm2"
                      ? "난이도 기반 자동 간격 조절"
                      : strat.intervals?.join(" → ") + "일"}
                  </p>
                </div>
                <div className="flex gap-1">
                  {strat.type !== "sm2" &&
                    (isGuest ? (
                      <Link
                        href="/join"
                        aria-label="수정"
                        className={buttonVariants({ variant: "ghost", size: "icon" })}
                      >
                        <Pencil className="h-4 w-4" />
                      </Link>
                    ) : (
                      <Button variant="ghost" size="icon" onClick={() => openEdit(strat)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    ))}
                  {!strat.isDefault && (
                    <Button variant="ghost" size="icon" onClick={() => handleDelete(strat.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
          )
        )}
      </div>

      <Dialog open={editModal.open} onOpenChange={(open) => setEditModal({ open })}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {editModal.strategy ? "전략 수정" : "새 전략"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>이름</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>간격 (일, 쉼표로 구분)</Label>
              <Input
                value={form.intervals}
                onChange={(e) => setForm({ ...form, intervals: e.target.value })}
                placeholder="1, 3, 7, 14, 30"
              />
            </div>
            <Button className="w-full" onClick={handleSave}>
              저장
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
