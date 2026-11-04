// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  createTaskSchema,
  createCategorySchema,
  updateCategorySchema,
  createStrategySchema,
  completeReviewSchema,
  signupSchema,
  verifySchema,
  socialSignupSchema,
} from "./validators";

const UUID = "123e4567-e89b-42d3-a456-426614174000";
const UUID2 = "123e4567-e89b-42d3-a456-426614174111";

describe("createTaskSchema", () => {
  // [Happy]
  it("[Happy] 유효한 입력을 통과시킨다", () => {
    const data = {
      categoryId: UUID,
      strategyId: UUID2,
      studyDate: "2026-05-23",
      title: "복습 카드",
    };
    const result = createTaskSchema.safeParse(data);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(data);
  });

  // [Boundary] title 길이 1 (min(1)) 통과
  it("[Boundary] title 길이 1자도 통과", () => {
    const result = createTaskSchema.safeParse({
      categoryId: UUID,
      strategyId: UUID2,
      studyDate: "2026-05-23",
      title: "x",
    });
    expect(result.success).toBe(true);
  });

  // [Error] categoryId가 uuid 아님
  it("[Error] categoryId가 uuid가 아니면 실패", () => {
    const result = createTaskSchema.safeParse({
      categoryId: "not-a-uuid",
      strategyId: UUID2,
      studyDate: "2026-05-23",
      title: "x",
    });
    expect(result.success).toBe(false);
  });

  // [Error] strategyId가 uuid 아님 (categoryId와 대칭)
  it("[Error] strategyId가 uuid가 아니면 실패", () => {
    const result = createTaskSchema.safeParse({
      categoryId: UUID,
      strategyId: "not-a-uuid",
      studyDate: "2026-05-23",
      title: "x",
    });
    expect(result.success).toBe(false);
  });

  // [Error] studyDate 형식 불일치 (regex)
  it("[Error] studyDate가 YYYY-MM-DD 형식이 아니면 실패", () => {
    const result = createTaskSchema.safeParse({
      categoryId: UUID,
      strategyId: UUID2,
      studyDate: "2026/05/23",
      title: "x",
    });
    expect(result.success).toBe(false);
  });

  // [Error] title 빈 문자열
  it("[Error] title이 빈 문자열이면 실패", () => {
    const result = createTaskSchema.safeParse({
      categoryId: UUID,
      strategyId: UUID2,
      studyDate: "2026-05-23",
      title: "",
    });
    expect(result.success).toBe(false);
  });
});

describe("createCategorySchema", () => {
  // [Happy]
  it("[Happy] 유효한 카테고리 입력을 통과시킨다", () => {
    const data = { name: "수학", iconName: "book", colorHex: "FF00AA" };
    const result = createCategorySchema.safeParse(data);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(data);
  });

  // [Boundary] name 길이 50 (max 경계), colorHex 소문자 허용
  it("[Boundary] name 50자 + 소문자 hex 통과", () => {
    const result = createCategorySchema.safeParse({
      name: "a".repeat(50),
      iconName: "i",
      colorHex: "abcdef",
    });
    expect(result.success).toBe(true);
  });

  // [Error] name 빈 문자열 (min 1 위반)
  it("[Error] name이 빈 문자열이면 실패 (min 1 미만)", () => {
    const result = createCategorySchema.safeParse({
      name: "",
      iconName: "book",
      colorHex: "FF00AA",
    });
    expect(result.success).toBe(false);
  });

  // [Error] name 51자 (max 초과)
  it("[Error] name 51자면 실패", () => {
    const result = createCategorySchema.safeParse({
      name: "a".repeat(51),
      iconName: "book",
      colorHex: "FF00AA",
    });
    expect(result.success).toBe(false);
  });

  // [Error] colorHex 자릿수 부족 (5자)
  it("[Error] colorHex가 6자리 hex가 아니면 실패", () => {
    const result = createCategorySchema.safeParse({
      name: "수학",
      iconName: "book",
      colorHex: "FF00A",
    });
    expect(result.success).toBe(false);
  });

  // [Error] colorHex에 # 포함 (regex 불일치)
  it("[Error] colorHex에 # 접두가 있으면 실패", () => {
    const result = createCategorySchema.safeParse({
      name: "수학",
      iconName: "book",
      colorHex: "#FF00AA",
    });
    expect(result.success).toBe(false);
  });

  // [Error] iconName 빈 문자열
  it("[Error] iconName이 빈 문자열이면 실패", () => {
    const result = createCategorySchema.safeParse({
      name: "수학",
      iconName: "",
      colorHex: "FF00AA",
    });
    expect(result.success).toBe(false);
  });
});

describe("updateCategorySchema (partial)", () => {
  // [Happy] 일부 필드만 제공
  it("[Happy] name만 제공해도 통과", () => {
    const result = updateCategorySchema.safeParse({ name: "변경된 이름" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual({ name: "변경된 이름" });
  });

  // [Boundary] 빈 객체도 통과 (모든 필드 optional)
  it("[Boundary] 빈 객체({})도 통과한다", () => {
    const result = updateCategorySchema.safeParse({});
    expect(result.success).toBe(true);
  });

  // [Error] 제공된 필드가 유효하지 않으면 실패 (partial이라도 검증은 유지)
  it("[Error] 제공된 colorHex가 잘못되면 실패", () => {
    const result = updateCategorySchema.safeParse({ colorHex: "zzzzzz" });
    expect(result.success).toBe(false);
  });
});

describe("createStrategySchema", () => {
  // [Happy]
  it("[Happy] 유효한 전략 입력을 통과시킨다", () => {
    const data = { name: "3-7-30", intervals: [3, 7, 30] };
    const result = createStrategySchema.safeParse(data);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data).toEqual(data);
  });

  // [Boundary] intervals 길이 1 (min 1 경계)
  it("[Boundary] intervals 원소 1개도 통과", () => {
    const result = createStrategySchema.safeParse({ name: "단일", intervals: [1] });
    expect(result.success).toBe(true);
  });

  // [Error] name 빈 문자열 (min 1 위반)
  it("[Error] name이 빈 문자열이면 실패 (min 1 미만)", () => {
    const result = createStrategySchema.safeParse({ name: "", intervals: [3] });
    expect(result.success).toBe(false);
  });

  // [Error] name 51자 (max 50 초과)
  it("[Error] name이 51자면 실패 (max 50 초과)", () => {
    const result = createStrategySchema.safeParse({
      name: "a".repeat(51),
      intervals: [3],
    });
    expect(result.success).toBe(false);
  });

  // [Error] intervals 빈 배열 (min(1) 위반)
  it("[Error] intervals가 빈 배열이면 실패", () => {
    const result = createStrategySchema.safeParse({ name: "x", intervals: [] });
    expect(result.success).toBe(false);
  });

  // [Error] intervals에 0 포함 (positive 위반)
  it("[Error] intervals에 0이 있으면 실패 (positive)", () => {
    const result = createStrategySchema.safeParse({ name: "x", intervals: [0, 3] });
    expect(result.success).toBe(false);
  });

  // [Error] intervals에 소수 포함 (int 위반)
  it("[Error] intervals에 소수가 있으면 실패 (int)", () => {
    const result = createStrategySchema.safeParse({ name: "x", intervals: [1.5] });
    expect(result.success).toBe(false);
  });
});

describe("completeReviewSchema", () => {
  // [Happy]
  it("[Happy] 유효한 rating을 통과시킨다", () => {
    const result = completeReviewSchema.safeParse({ rating: 2 });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.rating).toBe(2);
  });

  // [Boundary] rating optional → 미제공 통과
  it("[Boundary] rating 미제공(undefined)도 통과", () => {
    const result = completeReviewSchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.rating).toBeUndefined();
  });

  // [Boundary] rating 경계값 0, 3 통과
  it("[Boundary] rating 0과 3(min/max 경계) 통과", () => {
    expect(completeReviewSchema.safeParse({ rating: 0 }).success).toBe(true);
    expect(completeReviewSchema.safeParse({ rating: 3 }).success).toBe(true);
  });

  // [Error] rating 범위 초과 (4 > max 3)
  it("[Error] rating이 4면 실패 (max 3 초과)", () => {
    const result = completeReviewSchema.safeParse({ rating: 4 });
    expect(result.success).toBe(false);
  });

  // [Error] rating 음수 (min 0 미만)
  it("[Error] rating이 -1이면 실패 (min 0 미만)", () => {
    const result = completeReviewSchema.safeParse({ rating: -1 });
    expect(result.success).toBe(false);
  });

  // [Error] rating 소수 (int 위반)
  it("[Error] rating이 소수면 실패 (int)", () => {
    const result = completeReviewSchema.safeParse({ rating: 1.5 });
    expect(result.success).toBe(false);
  });
});

describe("signupSchema", () => {
  // [Happy] transform으로 emailRaw + emailStorage + emailKey가 동시에 산출됨 (Task 0.5)
  it("[Happy] 유효 입력 transform → emailRaw + emailStorage + emailKey 동시 산출", () => {
    const result = signupSchema.safeParse({
      email: "User+a@Gmail.com",
      password: "longEnough1",
      name: "x",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.emailRaw).toBe("User+a@Gmail.com");
      expect(result.data.emailStorage).toBe("user+a@gmail.com");
      expect(result.data.emailKey).toBe("user@gmail.com");
      expect(result.data.password).toBe("longEnough1");
      expect(result.data.name).toBe("x");
    }
  });

  // [Boundary] password 정확히 8자 PASS
  it("[Boundary] password 8자(min 경계) 통과", () => {
    const result = signupSchema.safeParse({
      email: "u@e.co",
      password: "12345678",
      name: "n",
    });
    expect(result.success).toBe(true);
  });

  // [Boundary] password 7자 FAIL (min 8 미만)
  it("[Boundary] password 7자면 실패 (min 8 미만)", () => {
    const result = signupSchema.safeParse({
      email: "user@example.com",
      password: "1234567",
      name: "홍길동",
    });
    expect(result.success).toBe(false);
  });

  // [Boundary] name 1자 PASS (min 경계), name 50자 (max 경계)
  it("[Boundary] name 1자 + 50자(max 경계) 통과", () => {
    expect(
      signupSchema.safeParse({
        email: "u@e.co",
        password: "12345678",
        name: "x",
      }).success,
    ).toBe(true);
    expect(
      signupSchema.safeParse({
        email: "u@e.co",
        password: "12345678",
        name: "n".repeat(50),
      }).success,
    ).toBe(true);
  });

  // [Boundary] name 빈 문자열 (min 1 위반)
  it("[Boundary] name 0자면 실패 (min 1 미만)", () => {
    const result = signupSchema.safeParse({
      email: "user@example.com",
      password: "password123",
      name: "",
    });
    expect(result.success).toBe(false);
  });

  // [Error] email 형식 불일치
  it("[Error] email 형식이 아니면 실패", () => {
    const result = signupSchema.safeParse({
      email: "not-an-email",
      password: "password123",
      name: "홍길동",
    });
    expect(result.success).toBe(false);
  });

  // [Error] name 51자 (max 50 초과)
  it("[Error] name이 51자면 실패 (max 50 초과)", () => {
    const result = signupSchema.safeParse({
      email: "user@example.com",
      password: "password123",
      name: "n".repeat(51),
    });
    expect(result.success).toBe(false);
  });
});

describe("verifySchema", () => {
  // [Happy] transform → emailStorage + emailKey + code (Task 0.5)
  it("[Happy] 유효 입력 transform → emailStorage + emailKey + code 산출", () => {
    const result = verifySchema.safeParse({
      email: "User+a@Gmail.com",
      code: "123456",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.emailStorage).toBe("user+a@gmail.com");
      expect(result.data.emailKey).toBe("user@gmail.com");
      expect(result.data.code).toBe("123456");
    }
  });

  // [Boundary] Gmail-class 변종이 동일 emailKey 산출 (foo.bar+tag@gmail.com & FOOBAR@googlemail.com → foobar@*)
  it("[Boundary] Gmail-class 변종은 동일 emailKey 산출", () => {
    const r1 = verifySchema.safeParse({ email: "Foo.Bar+tag@gmail.com", code: "000000" });
    const r2 = verifySchema.safeParse({ email: "FOOBAR@gmail.com", code: "000000" });
    expect(r1.success).toBe(true);
    expect(r2.success).toBe(true);
    if (r1.success && r2.success) {
      expect(r1.data.emailKey).toBe("foobar@gmail.com");
      expect(r2.data.emailKey).toBe("foobar@gmail.com");
    }
  });

  // [Error] missing code → reject
  it("[Error] code 누락 시 실패", () => {
    const result = verifySchema.safeParse({ email: "u@e.co" });
    expect(result.success).toBe(false);
  });

  // [Boundary] code 형식 제약: 정확히 6자리 숫자만 허용 (rl-verify F-A — HMAC 증폭 차단)
  it("[Boundary] code 비6자리/비숫자 → 실패 (빈/5자리/7자리/영문 포함)", () => {
    for (const bad of ["", "12345", "1234567", "12345a", "abcdef", " 123456"]) {
      const r = verifySchema.safeParse({ email: "u@e.co", code: bad });
      expect(r.success).toBe(false);
    }
  });

  // [Boundary] code 정확히 6자리 숫자 → 통과
  it("[Boundary] code 정확히 6자리 숫자 → 통과", () => {
    const r = verifySchema.safeParse({ email: "u@e.co", code: "000000" });
    expect(r.success).toBe(true);
  });
});

describe("socialSignupSchema", () => {
  // [Boundary] 이름 1자(min 경계) 통과
  it("[Boundary] name 1자 통과", () => {
    expect(socialSignupSchema.safeParse({ name: "a" }).success).toBe(true);
  });

  // [Boundary] 이름 50자(max 경계) 통과
  it("[Boundary] name 50자 통과", () => {
    expect(socialSignupSchema.safeParse({ name: "a".repeat(50) }).success).toBe(true);
  });

  // [Error] 빈 이름 → 실패
  it("[Error] name 0자면 실패", () => {
    expect(socialSignupSchema.safeParse({ name: "" }).success).toBe(false);
  });

  // [Error] 51자 → 실패
  it("[Error] name 51자면 실패", () => {
    expect(socialSignupSchema.safeParse({ name: "a".repeat(51) }).success).toBe(false);
  });
});
