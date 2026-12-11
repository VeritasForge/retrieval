"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Home, BarChart3, FolderOpen, Layers, Settings } from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "홈", icon: Home },
  { href: "/statistics", label: "통계", icon: BarChart3 },
  { href: "/categories", label: "카테고리", icon: FolderOpen },
  { href: "/strategies", label: "전략", icon: Layers },
  { href: "/settings", label: "설정", icon: Settings },
];

export function MobileNav() {
  const pathname = usePathname();
  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 h-(--bottom-nav-height) border-t bg-background z-50">
      <div className="flex h-full items-center justify-around">
        {NAV_ITEMS.map((item) => {
          const isActive = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            // prefetch: 이 화면들은 요청마다 서버에서 그려져 기본으로는 미리 받아지지 않는다.
            // 켜 두면 메뉴가 보일 때 미리 받아, 클릭할 때 서버 응답을 기다리지 않는다.
            <Link key={item.href} href={item.href} prefetch className={cn(
              "flex flex-col items-center gap-1 px-3 py-1 text-xs",
              isActive ? "text-primary" : "text-muted-foreground"
            )}>
              <item.icon className="h-5 w-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
