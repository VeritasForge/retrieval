import { describe, expect, it } from "vitest";
import { buttonVariants } from "./button";

const classes = (opts?: Parameters<typeof buttonVariants>[0]) =>
  buttonVariants(opts).split(/\s+/);

describe("buttonVariants hover", () => {
  it("파란 버튼은 올리면 밝은 파랑이 되고, 폭을 꽉 채운 경우가 아니면 5% 커진다", () => {
    const c = classes();
    expect(c).toContain("hover:bg-primary-hover");
    expect(c).toContain("[a]:hover:bg-primary-hover");
    expect(c).toContain("not-[.w-full]:hover:scale-105");
    expect(c).not.toContain("hover:bg-primary/90");
    expect(c).not.toContain("hover:scale-105");
  });

  it("폭을 꽉 채워도 커짐 제외 조건과 w-full이 함께 남는다", () => {
    const c = classes({ className: "w-full" });
    expect(c).toContain("w-full");
    expect(c).toContain("not-[.w-full]:hover:scale-105");
  });

  it("투명 버튼은 올리면 뚜렷한 회색이 깔리고 커지지 않는다", () => {
    const c = classes({ variant: "ghost" });
    expect(c).toContain("hover:bg-ghost-hover");
    expect(c).not.toContain("hover:bg-muted");
    expect(c.some((x) => x.includes("scale-105"))).toBe(false);
  });

  it.each(["icon", "icon-xs", "icon-sm", "icon-lg"] as const)(
    "아이콘 크기 %s 버튼은 올리면 5% 커진다",
    (size) => {
      expect(classes({ variant: "ghost", size })).toContain("hover:scale-105");
    }
  );

  it.each(["outline", "secondary", "destructive", "link"] as const)(
    "%s 버튼은 커지지 않는다",
    (variant) => {
      expect(classes({ variant }).some((x) => x.includes("scale-105"))).toBe(false);
    }
  );
});
