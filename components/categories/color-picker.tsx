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

type Props = {
  /** "#" 없는 6자리 hex. 대소문자 모두 받는다. */
  value: string;
  /** "#" 없는 대문자 6자리 hex로 알린다. */
  onChange: (hex: string) => void;
};

export function CategoryColorPicker({ value, onChange }: Props) {
  const current = value.toUpperCase();
  const isCustom = !CATEGORY_COLORS.some((c) => c.hex === current);

  return (
    <div className="space-y-3">
      <div className="grid w-fit grid-cols-6 gap-2">
        {CATEGORY_COLORS.map((c) => (
          <button
            key={c.hex}
            type="button"
            aria-label={c.name}
            aria-pressed={c.hex === current}
            onClick={() => onChange(c.hex)}
            className={cn(
              "h-9 w-9 rounded-full outline-none ring-offset-2 ring-offset-background focus-visible:ring-3 focus-visible:ring-ring/50",
              c.hex === current && "ring-2 ring-ring"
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
          "inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-dashed px-3 text-sm text-muted-foreground focus-within:ring-3 focus-within:ring-ring/50",
          isCustom && "border-solid border-ring text-foreground"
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
          className="sr-only"
          value={`#${current.toLowerCase()}`}
          onChange={(e) => onChange(e.target.value.slice(1).toUpperCase())}
        />
      </label>
    </div>
  );
}
