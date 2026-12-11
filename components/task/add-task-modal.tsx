"use client";

import { useState, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import Link from "next/link";
import { useIsGuest } from "@/components/guest/guest-mode-provider";
import { useUiStore } from "@/stores/ui-store";
import { today } from "@/lib/utils";

type Category = { id: string; name: string; iconName: string; colorHex: string };
type Strategy = { id: string; name: string; type: string; intervals: number[] | null };

type AddTaskModalProps = {
  categories: Category[];
  strategies: Strategy[];
  onAdd: (data: {
    categoryId: string;
    strategyId: string;
    studyDate: string;
    title: string;
  }) => void;
};

export function AddTaskModal({ categories, strategies, onAdd }: AddTaskModalProps) {
  const { addTaskModalOpen, closeAddTaskModal, lastCategoryId, lastStrategyId, rememberTaskChoice } =
    useUiStore();
  const isGuest = useIsGuest();
  const hasLockedSm2 = isGuest && strategies.some((s) => s.type === "sm2");

  const defaultCategoryId = useMemo(
    () => categories.find((c) => c.name === "알고리즘")?.id ?? categories[0]?.id ?? "",
    [categories]
  );
  const defaultStrategyId = useMemo(
    () => strategies.find((s) => s.name === "에빙하우스 (표준)")?.id ?? strategies[0]?.id ?? "",
    [strategies]
  );

  const [categoryId, setCategoryId] = useState("");
  const [strategyId, setStrategyId] = useState("");
  // null = 날짜를 직접 고르지 않음. 오늘 날짜를 state에 담아 두면 화면을 연 채 자정을 넘겼을 때 어제가 전송된다.
  const [studyDate, setStudyDate] = useState<string | null>(null);
  const [title, setTitle] = useState("");

  // 비회원은 SM-2를 고를 수 없다. 선택 항목의 비활성 표시와 기억값 판정이 같은 기준을 쓴다.
  const isLocked = (s: Strategy) => isGuest && s.type === "sm2";

  // 직전에 추가한 값은 지금 목록에 있고 고를 수 있을 때만 쓴다 (삭제됐거나 계정이 바뀐 경우 제외).
  const rememberedCategoryId = categories.some((c) => c.id === lastCategoryId) ? lastCategoryId : null;
  const rememberedStrategyId = strategies.some((s) => s.id === lastStrategyId && !isLocked(s))
    ? lastStrategyId
    : null;

  const effectiveCategoryId = categoryId || rememberedCategoryId || defaultCategoryId;
  const effectiveStrategyId = strategyId || rememberedStrategyId || defaultStrategyId;
  const effectiveStudyDate = studyDate ?? today();

  // 닫을 때 창 안의 선택을 비워, 다음에 열면 직전에 추가한 값이 나오게 한다.
  function handleClose() {
    closeAddTaskModal();
    setCategoryId("");
    setStrategyId("");
    setStudyDate(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveCategoryId || !effectiveStrategyId || !title.trim()) return;

    onAdd({
      categoryId: effectiveCategoryId,
      strategyId: effectiveStrategyId,
      studyDate: effectiveStudyDate,
      title: title.trim(),
    });
    rememberTaskChoice(effectiveCategoryId, effectiveStrategyId);
    handleClose();
    setTitle("");
  }

  return (
    <Dialog open={addTaskModalOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>새 학습 추가</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>제목</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="복습할 내용"
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <Label>카테고리</Label>
            <Select value={effectiveCategoryId} onValueChange={(v) => setCategoryId(v ?? "")}>
              <SelectTrigger>
                <SelectValue placeholder="카테고리 선택">
                  {(value: string | null) => {
                    const cat = categories.find((c) => c.id === value);
                    return cat ? <span style={{ color: `#${cat.colorHex}` }}>{cat.name}</span> : "카테고리 선택";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    <span style={{ color: `#${c.colorHex}` }}>{c.name}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>전략</Label>
            <Select value={effectiveStrategyId} onValueChange={(v) => setStrategyId(v ?? "")}>
              <SelectTrigger>
                <SelectValue placeholder="전략 선택">
                  {(value: string | null) => {
                    const strat = strategies.find((s) => s.id === value);
                    return strat ? strat.name : "전략 선택";
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {strategies.map((s) => (
                  <SelectItem key={s.id} value={s.id} disabled={isLocked(s)}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {hasLockedSm2 && (
              <p className="text-xs text-muted-foreground">
                SM-2는{" "}
                <Link href="/join" className="underline">
                  가입하면 쓸 수 있어요
                </Link>
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label>공부한 날</Label>
            <Input
              type="date"
              value={effectiveStudyDate}
              onChange={(e) => setStudyDate(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={handleClose}>
              취소
            </Button>
            <Button type="submit">추가하기</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
