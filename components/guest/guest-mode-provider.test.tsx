// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@/test/render";

const { setGuestModeSpy } = vi.hoisted(() => ({ setGuestModeSpy: vi.fn() }));
vi.mock("@/lib/api-client", () => ({ setGuestMode: setGuestModeSpy }));

import { GuestModeProvider, useIsGuest } from "./guest-mode-provider";

function Probe() {
  return <span data-testid="probe">{String(useIsGuest())}</span>;
}

describe("GuestModeProvider", () => {
  it("첫 렌더에서 setGuestMode를 호출한다", () => {
    setGuestModeSpy.mockClear();
    render(
      <GuestModeProvider isGuest={true}>
        <Probe />
      </GuestModeProvider>,
    );
    expect(setGuestModeSpy).toHaveBeenCalledWith(true);
  });

  it("useIsGuest가 prop 값을 돌려준다", () => {
    const { rerender } = render(
      <GuestModeProvider isGuest={true}>
        <Probe />
      </GuestModeProvider>,
    );
    expect(screen.getByTestId("probe").textContent).toBe("true");
    rerender(
      <GuestModeProvider isGuest={false}>
        <Probe />
      </GuestModeProvider>,
    );
    expect(screen.getByTestId("probe").textContent).toBe("false");
    expect(setGuestModeSpy).toHaveBeenLastCalledWith(false);
  });
});
