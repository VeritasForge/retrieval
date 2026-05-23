// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

// next-auth/react SessionProvider mock — children을 그대로 렌더하는지만 검증.
vi.mock("next-auth/react", () => ({
  SessionProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="session-provider">{children}</div>
  ),
}));

import { Providers } from "./providers";

// 순수 wrapper — [Error] 자연 부재 (children을 SessionProvider로 감싸기만 함).
describe("Providers", () => {
  // [Happy] children을 SessionProvider 안에 렌더
  it("[Happy] children을 SessionProvider로 감싸 렌더", () => {
    render(
      <Providers>
        <span data-testid="child">내용</span>
      </Providers>
    );
    const provider = screen.getByTestId("session-provider");
    expect(provider).toBeTruthy();
    expect(provider.querySelector("[data-testid='child']")).toBeTruthy();
  });

  // [Boundary] children 없음 — 에러 없이 렌더
  it("[Boundary] children 없이도 정상 렌더", () => {
    render(<Providers>{null}</Providers>);
    expect(screen.getByTestId("session-provider")).toBeTruthy();
  });
});
