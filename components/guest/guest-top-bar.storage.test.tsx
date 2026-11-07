// @vitest-environment jsdom
// 저장소를 모의하지 않는다: 렌더한 뒤에 실제 쓰기가 실패해야 안내 문구가 나타나는지 확인한다.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@/test/render";
import { clearGuestData, readGuestData, writeGuestData } from "@/lib/guest/store";
import { GuestTopBar } from "./guest-top-bar";

describe("GuestTopBar 실제 저장소", () => {
  beforeEach(() => {
    clearGuestData();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("렌더 뒤 쓰기가 실패하면 이 기기에 저장되지 않아요 문구가 나타나고, 쓰기가 다시 성공하면 사라진다", () => {
    render(<GuestTopBar />);
    expect(screen.queryByText("이 기기에 저장되지 않아요")).toBeNull();

    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    act(() => writeGuestData(readGuestData()));
    expect(screen.getByText("이 기기에 저장되지 않아요")).toBeTruthy();

    setItem.mockRestore();
    act(() => writeGuestData(readGuestData()));
    expect(screen.queryByText("이 기기에 저장되지 않아요")).toBeNull();
  });
});
