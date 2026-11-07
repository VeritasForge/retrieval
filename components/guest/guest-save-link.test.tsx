// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@/test/render";
import { GuestSaveLink } from "./guest-save-link";

describe("GuestSaveLink", () => {
  it("GuestSaveLink는 /join으로 연결된다", () => {
    render(<GuestSaveLink />);
    expect(screen.getByRole("link", { name: "기록 저장하기" }).getAttribute("href")).toBe("/join");
  });
});
