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
      {/* justify-center: 사이드바와 본문을 한 덩어리로 가운데에 둔다. 큰 화면에서 메뉴가 화면 왼쪽 끝에 떨어져 본문까지 멀어지는 것을 막는다. */}
      <div className="flex min-h-screen justify-center">
        <Sidebar />
        {/* 아래 여백은 하단 메뉴 높이만큼이다. 데스크톱에서는 메뉴가 없어 값이 0이다(globals.css의 --bottom-nav-height). */}
        <main className="min-w-0 max-w-4xl flex-1 pb-(--bottom-nav-height)">
          <div className="p-4 md:p-6">
            {isGuest && <GuestTopBar />}
            {children}
            {/* 모바일에서 아래 알약은 본문 위에 떠 있다. 끝까지 스크롤했을 때 마지막 내용이 알약에 덮이지 않도록 빈 여백을 둔다. */}
            {isGuest && <div aria-hidden className="h-10 md:hidden" />}
            {isGuest && (
              // 모바일은 하단 메뉴 위 1rem, 화면 왼쪽에 띄운다(fixed). 오른쪽은 대시보드의 추가 버튼(page.tsx) 자리다.
              // 데스크톱은 본문 열 아래쪽에 붙여(sticky) 추가 버튼과 같은 열 안에서 보이게 한다.
              // 바닥에서의 거리는 두 경우 모두 "하단 메뉴 높이 + 1rem"이다(데스크톱은 메뉴 높이가 0).
              <div className="fixed bottom-[calc(var(--bottom-nav-height)+1rem)] left-4 z-40 rounded-full border bg-background px-3 py-1.5 text-xs shadow-sm md:sticky md:left-auto md:mt-2 md:w-fit">
                <GuestSaveLink />
              </div>
            )}
          </div>
        </main>
        <MobileNav />
        {isGuest && <GuestLifecycle />}
        {!isGuest && <GuestImportRunner />}
        {/* toast를 쓰는 게스트 만료 안내와 로그인 사용자 안내가 함께 쓰므로 게스트 여부와 무관하게 한 번만 둔다. */}
        <Toaster />
      </div>
    </GuestModeProvider>
  );
}
