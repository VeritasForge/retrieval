"use client";

import { useTheme } from "@wrksz/themes/client";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function ThemeSelector() {
  const { theme, setTheme } = useTheme();
  return (
    <Select value={theme} onValueChange={(v) => v && setTheme(v)}>
      <SelectTrigger className="w-48">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="light">라이트</SelectItem>
        <SelectItem value="dark">다크</SelectItem>
        <SelectItem value="system">시스템</SelectItem>
      </SelectContent>
    </Select>
  );
}
