"use client";

import { useState } from "react";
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
import { Trash2 } from "lucide-react";

type Category = { id: string; name: string; iconName: string; colorHex: string };
type Strategy = { id: string; name: string; type: string; intervals: number[] | null };

type EditTaskModalProps = {
  categories: Category[];
  strategies: Strategy[];
  onEdit: (taskId: string, data: {
    categoryId: string;
    strategyId: string;
    studyDate: string;
    title: string;
  }) => void;
  onDelete: (taskId: string) => void;
};

export function EditTaskModal({ categories, strategies, onEdit, onDelete }: EditTaskModalProps) {
  const { editTaskTarget, closeEditTaskModal } = useUiStore();
  const isGuest = useIsGuest();
  const hasLockedSm2 = isGuest && strategies.some((s) => s.type === "sm2");
  const [categoryId, setCategoryId] = useState(editTaskTarget?.categoryId ?? "");
  const [strategyId, setStrategyId] = useState(editTaskTarget?.strategyId ?? "");
  const [studyDate, setStudyDate] = useState(editTaskTarget?.studyDate ?? "");
  const [title, setTitle] = useState(editTaskTarget?.title ?? "");

  // 편집 대상이 바뀌면 그리는 도중에 입력값을 맞춘다 (effect로 한 번 더 그리지 않는다).
  // 대상이 null이 될 때(닫힘)는 값을 두어, 닫히는 동안 입력칸이 비지 않게 한다.
  const [prevTarget, setPrevTarget] = useState(editTaskTarget);
  if (editTaskTarget !== prevTarget) {
    setPrevTarget(editTaskTarget);
    if (editTaskTarget) {
      setCategoryId(editTaskTarget.categoryId);
      setStrategyId(editTaskTarget.strategyId);
      setStudyDate(editTaskTarget.studyDate);
      setTitle(editTaskTarget.title);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    /* v8 ignore next -- 도달불가 방어 가드 (다이얼로그는 editTaskTarget 있을 때만 열려 submit 경로 없음, 리뷰 F-03) */
    if (!editTaskTarget) return;
    if (!categoryId || !strategyId || !title.trim()) return;

    onEdit(editTaskTarget.taskId, {
      categoryId,
      strategyId,
      studyDate,
      title: title.trim(),
    });
    closeEditTaskModal();
  }

  function handleDelete() {
    /* v8 ignore next -- 도달불가 방어 가드 (다이얼로그는 editTaskTarget 있을 때만 열려 delete 경로 없음, 리뷰 F-03) */
    if (!editTaskTarget) return;
    onDelete(editTaskTarget.taskId);
    closeEditTaskModal();
  }

  return (
    <Dialog open={!!editTaskTarget} onOpenChange={(open) => !open && closeEditTaskModal()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>학습 수정</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>제목</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="복습할 내용"
            />
          </div>

          <div className="space-y-2">
            <Label>카테고리</Label>
            <Select value={categoryId} onValueChange={(v) => setCategoryId(v ?? "")}>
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
            <Select value={strategyId} onValueChange={(v) => setStrategyId(v ?? "")}>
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
                  <SelectItem key={s.id} value={s.id} disabled={isGuest && s.type === "sm2"}>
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
              value={studyDate}
              onChange={(e) => setStudyDate(e.target.value)}
            />
          </div>

          <div className="flex justify-between">
            <Button type="button" variant="destructive" size="sm" onClick={handleDelete}>
              <Trash2 className="h-4 w-4 mr-1" />
              삭제
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={closeEditTaskModal}>
                취소
              </Button>
              <Button type="submit">저장</Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
