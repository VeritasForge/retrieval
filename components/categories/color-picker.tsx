import { useId, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";

/** 카테고리 색 견본. 무지개 순서이며, 기본 카테고리 6개의 색이 모두 들어 있다. */
export const CATEGORY_COLORS: readonly { hex: string; name: string }[] = [
  { hex: "EF4444", name: "빨강" },
  { hex: "F97316", name: "주황" },
  { hex: "F59E0B", name: "호박" },
  { hex: "84CC16", name: "연두" },
  { hex: "10B981", name: "초록" },
  { hex: "14B8A6", name: "청록" },
  { hex: "0EA5E9", name: "하늘" },
  { hex: "3B82F6", name: "파랑" },
  { hex: "6366F1", name: "남색" },
  { hex: "8B5CF6", name: "보라" },
  { hex: "EC4899", name: "분홍" },
  { hex: "F43F5E", name: "장미" },
];

const STEP_BY_KEY: Record<string, number | undefined> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

type Props = {
  /** "#" 없는 6자리 hex. 대소문자 모두 받는다. */
  value: string;
  /** "#" 없는 대문자 6자리 hex로 알린다. */
  onChange: (hex: string) => void;
};

export function CategoryColorPicker({ value, onChange }: Props) {
  const customHintId = useId();
  const current = value.toUpperCase();
  const selectedIndex = CATEGORY_COLORS.findIndex((c) => c.hex === current);
  const isCustom = selectedIndex === -1;
  // Tab은 견본 묶음에서 한 번만 멈춘다: 선택된 견본, 없으면 첫 견본.
  const tabStopIndex = isCustom ? 0 : selectedIndex;

  // 방향키로 견본 사이를 옮겨 가며 고른다(여러 개 중 하나 고르기의 표준 조작).
  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>, index: number) {
    const step = STEP_BY_KEY[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (index + step + CATEGORY_COLORS.length) % CATEGORY_COLORS.length;
    onChange(CATEGORY_COLORS[next].hex);
    (e.currentTarget.children[next] as HTMLElement).focus();
  }

  return (
    <div className="space-y-3">
      <div
        role="radiogroup"
        aria-label="색상"
        className="grid w-fit grid-cols-6 gap-2"
        onKeyDown={(e) =>
          handleKeyDown(e, Array.prototype.indexOf.call(e.currentTarget.children, e.target))
        }
      >
        {CATEGORY_COLORS.map((c, i) => (
          <button
            key={c.hex}
            type="button"
            role="radio"
            aria-label={c.name}
            aria-checked={i === selectedIndex}
            tabIndex={i === tabStopIndex ? 0 : -1}
            onClick={() => onChange(c.hex)}
            // 선택은 바깥 테두리(outline), 키보드 초점은 번짐(ring)으로 따로 보여 준다.
            className={cn(
              "h-9 w-9 rounded-full outline-offset-2 outline-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
              i === selectedIndex ? "outline-2" : "outline-none"
            )}
            style={{ backgroundColor: `#${c.hex}` }}
          />
        ))}
      </div>
      {/* 브라우저 색 선택기는 "#"가 붙은 소문자 값을 주고받는다. */}
      <label
        data-testid="custom-color"
        data-selected={isCustom ? "" : undefined}
        className={cn(
          "inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-dashed px-3 text-sm text-muted-foreground has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
          isCustom && "border-solid border-foreground text-foreground"
        )}
      >
        <span
          data-testid="custom-color-dot"
          className="h-4 w-4 rounded-full border"
          style={isCustom ? { backgroundColor: `#${current}` } : undefined}
        />
        다른 색 고르기
        <input
          type="color"
          aria-label="다른 색 고르기"
          aria-describedby={isCustom ? customHintId : undefined}
          className="sr-only"
          value={`#${current.toLowerCase()}`}
          onChange={(e) => onChange(e.target.value.slice(1).toUpperCase())}
        />
        {isCustom && (
          <span id={customHintId} className="sr-only">
            현재 선택된 색
          </span>
        )}
      </label>
    </div>
  );
}
