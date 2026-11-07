import { auth } from "@/lib/auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ThemeSelector } from "./theme-selector";
import { SignOutButton } from "./sign-out-button";

// proxy.ts는 비로그인 방문자도 통과시킨다. session이 null이면 게스트 체험 중이므로
// 프로필·로그아웃 대신 체험 안내와 로그인·가입 링크를 보여 준다(테마 선택은 유지).
export default async function SettingsPage() {
  const session = await auth();

  if (!session) {
    return (
      <div>
        <h1 className="text-2xl font-bold mb-6">설정</h1>

        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="text-lg">체험 중이에요</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              지금은 로그인 없이 체험하는 중이라 기록이 이 기기에만 임시로 남아요. 로그인하거나 가입하면 기록을 계정에 저장할 수 있어요.
            </p>
            <div className="flex gap-2">
              {/* Link 대신 일반 <a>로 전체 페이지 이동한다. 클라이언트 라우터 캐시의 게스트 레이아웃,
                  api-client의 guestMode, SWR 캐시를 한 번에 비워 로그인 뒤 게스트 모드가 남지 않게 한다. */}
              <a href="/login" className={buttonVariants()}>
                로그인
              </a>
              <a href="/signup" className={buttonVariants({ variant: "outline" })}>
                가입
              </a>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">테마</CardTitle>
          </CardHeader>
          <CardContent>
            <ThemeSelector />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">설정</h1>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-lg">프로필</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <div>
            <Label className="text-muted-foreground">이름</Label>
            <p className="font-medium">{session?.user?.name ?? "-"}</p>
          </div>
          <div>
            <Label className="text-muted-foreground">이메일</Label>
            <p className="font-medium">{session?.user?.email ?? "-"}</p>
          </div>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="text-lg">테마</CardTitle>
        </CardHeader>
        <CardContent>
          <ThemeSelector />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">계정</CardTitle>
        </CardHeader>
        <CardContent>
          <SignOutButton />
        </CardContent>
      </Card>
    </div>
  );
}
