// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { render, screen } from "@/test/render";
import Loading from "./loading";

describe("(main) loading", () => {
  // 메뉴를 눌렀는데 다음 화면을 아직 못 받았을 때 곧바로 보여 줄 화면.
  it("다른 화면과 같은 로딩 문구를 보여 준다", () => {
    render(<Loading />);
    expect(screen.getByText("로딩 중...")).toBeTruthy();
  });
});
