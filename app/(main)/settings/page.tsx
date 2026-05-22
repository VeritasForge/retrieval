import { auth } from "@/lib/auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ThemeSelector } from "./theme-selector";
import { SignOutButton } from "./sign-out-button";

// 인증 보호: proxy.ts middleware가 비로그인 시 /login으로 redirect.
// session이 null인 경우는 middleware 매처가 변경된 비정상 상태 — '-' fallback 안전.
export default async function SettingsPage() {
  const session = await auth();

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
