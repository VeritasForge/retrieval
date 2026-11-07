import { auth } from "@/lib/auth";
import { Sidebar } from "@/components/layout/sidebar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { GuestSaveLink } from "@/components/guest/guest-save-link";
import { GuestTopBar } from "@/components/guest/guest-top-bar";
import { GuestLifecycle } from "@/components/guest/guest-lifecycle";
import { GuestImportRunner } from "@/components/guest/guest-import-runner";
import { Toaster } from "@/components/ui/sonner";
import { GuestModeProvider } from "@/components/guest/guest-mode-provider";

// 비로그인 방문자도 (main) 라우트에 들어올 수 있다(proxy.ts가 통과시킨다).
// 세션이 없으면 게스트 체험 모드이며, 데이터는 브라우저 저장소가 응답한다.
// 서버 /api/*는 proxy 밖이고 각 핸들러가 로그인을 요구하므로, 게스트가 서버 데이터를 읽거나 쓸 수는 없다.
export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const isGuest = !session?.user?.id;

  return (
    <GuestModeProvider isGuest={isGuest}>
      <div className="flex min-h-screen">
        <Sidebar />
        <main className="flex-1 pb-16 md:pb-0">
          <div className="mx-auto max-w-4xl p-4 md:p-6">
            {isGuest && <GuestTopBar />}
            {children}
          </div>
        </main>
        <MobileNav />
        {isGuest && <GuestLifecycle />}
        {!isGuest && <GuestImportRunner />}
        {/* toast를 쓰는 게스트 만료 안내와 로그인 사용자 안내가 함께 쓰므로 게스트 여부와 무관하게 한 번만 둔다. */}
        <Toaster />
        {isGuest && (
          // 모바일은 하단 내비(높이 약 4rem) 위로, 데스크톱은 우하단 구석에 띄운다.
          // 데스크톱 right-24(96px): 대시보드 FAB(page.tsx, right-6 + w-14 = 오른쪽에서 80px까지)의 왼쪽에 16px 띄워 가리지 않게 한다.
          <div className="fixed bottom-20 right-4 z-40 rounded-full border bg-background px-3 py-1.5 text-xs shadow-sm md:bottom-4 md:right-24">
            <GuestSaveLink />
          </div>
        )}
      </div>
    </GuestModeProvider>
  );
}
