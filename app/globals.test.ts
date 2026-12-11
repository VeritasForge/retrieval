import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

// 하단 메뉴(mobile-nav.tsx), 본문 아래 여백과 게스트 알약(layout.tsx), 추가 버튼(page.tsx)은
// 클래스에서 --bottom-nav-height를 이름으로만 가리킨다. 이 값의 정의가 바뀌거나 사라지면
// 그 클래스들의 var()가 전부 무효가 되어 화면 배치가 깨지는데, 클래스 이름만 보는 테스트는 그대로 통과한다.
// 그래서 정의 자체를 여기서 고정한다.
const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");

describe("globals.css — 하단 메뉴 높이 값 --bottom-nav-height", () => {
  // 높이 숫자 자체는 고정하지 않는다. 메뉴 높이를 바꿀 때 globals.css 한 곳만 고치면 되게 하려는 값이기 때문이다.
  // 0이 아닌 값만 인정한다. 그러지 않으면 아래의 넓은 화면용 0px 정의가 이 검사까지 통과시킨다.
  it("[Happy] 기본값(좁은 화면)이 0이 아닌, 단위가 붙은 길이로 정의되어 있다", () => {
    expect(css).toMatch(/:root\s*\{[^}]*--bottom-nav-height:\s*[1-9]\d*(\.\d+)?(rem|px);/);
  });

  // 0에 단위가 없으면 calc(var(--bottom-nav-height) + 1rem)이 무효가 되어 버튼·알약의 위치 지정이 사라진다.
  it("[Boundary] 폭 48rem(Tailwind md) 이상에서는 단위가 붙은 0px이다", () => {
    expect(css).toMatch(
      /@media\s*\(min-width:\s*48rem\)\s*\{\s*:root\s*\{\s*--bottom-nav-height:\s*0px;\s*\}\s*\}/,
    );
  });
});
