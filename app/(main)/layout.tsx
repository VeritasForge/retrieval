import { Sidebar } from "@/components/layout/sidebar";
import { MobileNav } from "@/components/layout/mobile-nav";

// Auth gate: 모든 (main) 라우트는 proxy.ts middleware로 보호됨.
// 비로그인 사용자는 /login으로 redirect (matcher: api/_next/* 제외 전부).
// proxy.ts 매처가 변경되면 settings/dashboard 등이 노출될 수 있으니 함께 검토 필수.
export default function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <main className="flex-1 pb-16 md:pb-0">
        <div className="mx-auto max-w-4xl p-4 md:p-6">{children}</div>
      </main>
      <MobileNav />
    </div>
  );
}
