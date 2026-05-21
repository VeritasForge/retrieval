import { describe, it, expect } from "vitest";
import { Code2 } from "lucide-react";
import { ICON_REGISTRY, getDomainIconKey, type IconKey } from "./domain-icon";

describe("ICON_REGISTRY", () => {
  it("[Happy] code-2 키로 Code2 컴포넌트 export", () => {
    expect(ICON_REGISTRY["code-2"]).toBe(Code2);
  });

  it("[Boundary] runtime — 알 수 없는 key 인덱싱은 undefined (소비자 측 ?? LinkIcon 가드 전제)", () => {
    // 타입 캐스팅으로 런타임 동작 검증 (server-client 버전 스큐 대비)
    const unknown = ICON_REGISTRY["unknown-key" as IconKey];
    expect(unknown).toBeUndefined();
  });
});

describe("getDomainIconKey", () => {
  // [Happy]
  it("[Happy] leetcode.com → code-2", () => {
    expect(getDomainIconKey("https://leetcode.com/problems/two-sum")).toBe("code-2");
  });

  // [Boundary]
  it("[Boundary] www. 서브도메인 정규화 후 매칭", () => {
    expect(getDomainIconKey("https://www.leetcode.com/problems/foo")).toBe("code-2");
  });

  it("[Boundary] 대문자 호스트 정규화 후 매칭", () => {
    expect(getDomainIconKey("https://LEETCODE.com/problems/foo")).toBe("code-2");
  });

  it("[Boundary] 매핑되지 않은 도메인 → null", () => {
    expect(getDomainIconKey("https://other.com/")).toBeNull();
  });

  // [Error]
  it("[Error] invalid URL — 예외 던지지 않고 null", () => {
    expect(getDomainIconKey("not-a-url")).toBeNull();
  });
});
