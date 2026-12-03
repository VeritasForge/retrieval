"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui-store";
import { ThemeToggle } from "./theme-toggle";
import { Home, BarChart3, FolderOpen, Layers, Settings, PanelLeftClose, PanelLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

const NAV_ITEMS = [
  { href: "/", label: "대시보드", icon: Home },
  { href: "/statistics", label: "통계", icon: BarChart3 },
  { href: "/categories", label: "카테고리", icon: FolderOpen },
  { href: "/strategies", label: "전략", icon: Layers },
  { href: "/settings", label: "설정", icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const { sidebarCollapsed, toggleSidebar } = useUiStore();

  return (
    <aside className={cn(
      "hidden md:flex flex-col border-r border-sidebar-border bg-sidebar min-h-[100dvh] sticky top-0 transition-all",
      sidebarCollapsed ? "w-16" : "w-56"
    )}>
      <div className="flex items-center justify-between border-b border-sidebar-border p-4">
        {!sidebarCollapsed && (
          <span className="text-base font-semibold tracking-tight">
            Retrieval
          </span>
        )}
        <Button variant="ghost" size="icon" onClick={toggleSidebar}>
          {sidebarCollapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </Button>
      </div>
      <nav className="flex-1 space-y-1 px-2 py-3">
        {NAV_ITEMS.map((item) => {
          const isActive = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            // prefetch: 이 화면들은 요청마다 서버에서 그려져 기본으로는 미리 받아지지 않는다.
            // 켜 두면 메뉴가 보일 때 미리 받아, 클릭할 때 서버 응답을 기다리지 않는다.
            <Link key={item.href} href={item.href} prefetch className={cn(
              "relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-all",
              isActive
                ? "neon-accent-bar bg-sidebar-accent text-sidebar-accent-foreground before:left-0"
                : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
            )}>
              <item.icon className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>{item.label}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-sidebar-border p-2">
        <ThemeToggle />
      </div>
    </aside>
  );
}
