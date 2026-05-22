import { auth } from "@/lib/auth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ThemeSelector } from "./theme-selector";
import { SignOutButton } from "./sign-out-button";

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
