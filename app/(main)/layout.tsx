import { auth } from "@/lib/auth";
import { Sidebar } from "@/components/layout/sidebar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { GuestTopBar } from "@/components/guest/guest-top-bar";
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
      </div>
    </GuestModeProvider>
  );
}
