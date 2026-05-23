// @vitest-environment node
import { describe, it, expect } from "vitest";
import { calculateSm2, previewSm2 } from "./sm2";

/**
 * SM-2 algorithm reference (lib/sm2.ts):
 *   rating → quality: 0→0, 1→2, 2→4, 3→5  (unknown rating → quality 0)
 *   quality < 3  → fail: repetitions=0, interval=1
 *   quality >= 3 → pass:
 *      repetitions===0 → interval=1
 *      repetitions===1 → interval=6
 *      else            → interval=round(interval * EF)
 *      repetitions += 1
 *   EF' = EF + (0.1 - (5-q)*(0.08 + (5-q)*0.02)), floor 1.3
 *   graduated = interval > 180
 */

// Helper: EF delta per quality (derived from the formula, see file header doc)
//   q=0 → -0.8, q=2 → -0.32, q=4 → 0, q=5 → +0.1

describe("calculateSm2", () => {
  // ───────────────────────── [Happy] ─────────────────────────
  // Parametrized table over rating, with a representative card state.
  // Base card: EF=2.5, interval=10, repetitions=2 (already in the "else" branch).
  describe("[Happy] rating별 입출력 (EF=2.5, interval=10, repetitions=2)", () => {
    it.each([
      // rating, expectedEF, expectedInterval, expectedReps, expectedGraduated
      // fail branch (quality < 3): interval=1, reps=0
      { rating: 0, ef: 1.7, interval: 1, reps: 0, graduated: false }, // q=0, EF 2.5-0.8=1.7
      { rating: 1, ef: 2.18, interval: 1, reps: 0, graduated: false }, // q=2, EF 2.5-0.32=2.18
      // pass branch (quality >= 3, reps=2 → else): interval=round(10*EF)
      { rating: 2, ef: 2.5, interval: 25, reps: 3, graduated: false }, // q=4, EF unchanged, round(10*2.5)=25
      { rating: 3, ef: 2.6, interval: 25, reps: 3, graduated: false }, // q=5, EF 2.5+0.1=2.6, interval=round(10*EF_in 2.5)=25
    ])(
      "rating $rating → EF $ef, interval $interval, reps $reps, graduated $graduated",
      ({ rating, ef, interval, reps, graduated }) => {
        const out = calculateSm2({
          easinessFactor: 2.5,
          interval: 10,
          repetitions: 2,
          rating,
        });
        expect(out.easinessFactor).toBeCloseTo(ef, 10);
        expect(out.interval).toBe(interval);
        expect(out.repetitions).toBe(reps);
        expect(out.graduated).toBe(graduated);
      },
    );
  });

  // interval = round(interval * EF_BEFORE_UPDATE). The code computes interval
  // using the *input* easinessFactor, THEN updates EF. To prove the BEFORE/AFTER
  // distinction we need an input where the two diverge after rounding — so we use
  // EF=2.4 (rating 3 → q=5 → ΔEF=+0.1 → new EF 2.5):
  //   interval BEFORE update: round(10 * 2.4) = round(24)   = 24
  //   interval AFTER  update: round(10 * 2.5) = round(25)   = 25  ← NOT used
  // round(10*2.5)=25 != round(10*2.4)=24, so 24 unambiguously proves the input EF is used.
  it("[Happy] interval은 EF 업데이트 전 값으로 계산된다 (EF=2.4, rating 3)", () => {
    const out = calculateSm2({
      easinessFactor: 2.4,
      interval: 10,
      repetitions: 2,
      rating: 3,
    });
    // interval uses input EF (2.4): round(10*2.4)=24, NOT round(10*2.5)=25
    expect(out.interval).toBe(24);
    expect(out.easinessFactor).toBeCloseTo(2.5, 10);
  });

  // ──────────────────────── [Boundary] ────────────────────────

  // repetitions === 0 → interval forced to 1 (first successful review)
  it("[Boundary] pass + repetitions=0 → interval=1, reps=1", () => {
    const out = calculateSm2({
      easinessFactor: 2.5,
      interval: 99, // ignored on first rep
      repetitions: 0,
      rating: 2, // q=4
    });
    expect(out.interval).toBe(1);
    expect(out.repetitions).toBe(1);
    expect(out.easinessFactor).toBeCloseTo(2.5, 10);
    expect(out.graduated).toBe(false);
  });

  // repetitions === 1 → interval forced to 6 (second successful review)
  it("[Boundary] pass + repetitions=1 → interval=6, reps=2", () => {
    const out = calculateSm2({
      easinessFactor: 2.5,
      interval: 99, // ignored on second rep
      repetitions: 1,
      rating: 3, // q=5
    });
    expect(out.interval).toBe(6);
    expect(out.repetitions).toBe(2);
    expect(out.easinessFactor).toBeCloseTo(2.6, 10);
    expect(out.graduated).toBe(false);
  });

  // EF floor: low EF + worst rating (rating=0, q=0, fail 분기) must clamp at 1.3
  it("[Boundary] fail 분기(rating=0)에서 EF가 1.3 미만으로 내려가면 1.3으로 클램프", () => {
    const out = calculateSm2({
      easinessFactor: 1.3, // already at floor
      interval: 10,
      repetitions: 5,
      rating: 0, // q=0 → fail 분기 → delta -0.8 → 1.3-0.8=0.5 → clamp 1.3
    });
    expect(out.easinessFactor).toBe(1.3);
  });

  // EF exactly at boundary should NOT clamp when result >= 1.3
  it("[Boundary] EF 업데이트 결과가 정확히 1.3 이상이면 클램프하지 않음", () => {
    // EF=2.1, rating 1 (q=2, delta -0.32) → 1.78 (> 1.3, no clamp)
    const out = calculateSm2({
      easinessFactor: 2.1,
      interval: 10,
      repetitions: 3,
      rating: 1,
    });
    expect(out.easinessFactor).toBeCloseTo(1.78, 10);
  });

  // graduation: interval just over the 180-day threshold
  it("[Boundary] interval이 180 초과면 graduated=true", () => {
    // EF=2.5, interval=100, reps=3 (else) → round(100*2.5)=250 > 180
    const out = calculateSm2({
      easinessFactor: 2.5,
      interval: 100,
      repetitions: 3,
      rating: 2, // pass, EF unchanged
    });
    expect(out.interval).toBe(250);
    expect(out.graduated).toBe(true);
  });

  // graduation: interval exactly == 180 → NOT graduated (strict >)
  it("[Boundary] interval이 정확히 180이면 graduated=false (strict >)", () => {
    // EF=2.0, interval=90, reps=3 → round(90*2.0)=180, not > 180
    const out = calculateSm2({
      easinessFactor: 2.0,
      interval: 90,
      repetitions: 3,
      rating: 2,
    });
    expect(out.interval).toBe(180);
    expect(out.graduated).toBe(false);
  });

  // graduation can never trigger on the fail branch (interval forced to 1)
  it("[Boundary] fail 분기에서는 graduated 항상 false (interval=1)", () => {
    const out = calculateSm2({
      easinessFactor: 2.5,
      interval: 999,
      repetitions: 9,
      rating: 0,
    });
    expect(out.interval).toBe(1);
    expect(out.graduated).toBe(false);
  });

  // Math.round half-rounding behavior on the else branch
  it("[Boundary] interval 계산 시 Math.round 적용 (2.5 → 3)", () => {
    // EF=1.5, interval=3, reps=2 → 3*1.5=4.5 → round=5 (round-half-up)... verify
    const out = calculateSm2({
      easinessFactor: 1.5,
      interval: 3,
      repetitions: 2,
      rating: 2, // pass, EF unchanged
    });
    expect(out.interval).toBe(Math.round(3 * 1.5)); // 5
  });

  // ───────────────────────── [Error] ─────────────────────────
  // Unknown / out-of-range rating falls back to quality 0 (?? 0 branch) → fail path
  it("[Error] 정의되지 않은 rating(99) → quality 0 폴백 → fail 분기", () => {
    const out = calculateSm2({
      easinessFactor: 2.5,
      interval: 50,
      repetitions: 4,
      rating: 99, // not in RATING_TO_QUALITY → ?? 0 → quality 0 → fail
    });
    expect(out.interval).toBe(1);
    expect(out.repetitions).toBe(0);
    expect(out.easinessFactor).toBeCloseTo(1.7, 10); // 2.5 - 0.8
    expect(out.graduated).toBe(false);
  });

  it("[Error] 음수 rating(-1) → quality 0 폴백 → fail 분기", () => {
    const out = calculateSm2({
      easinessFactor: 2.5,
      interval: 50,
      repetitions: 4,
      rating: -1,
    });
    expect(out.interval).toBe(1);
    expect(out.repetitions).toBe(0);
  });
});

describe("previewSm2", () => {
  // [Happy] returns interval for each rating 0..3 derived from calculateSm2
  it("[Happy] rating 0~3 각각의 interval 미리보기 반환", () => {
    const input = { easinessFactor: 2.5, interval: 10, repetitions: 2 };
    const preview = previewSm2(input);

    expect(preview).toEqual({
      0: calculateSm2({ ...input, rating: 0 }).interval, // fail → 1
      1: calculateSm2({ ...input, rating: 1 }).interval, // fail → 1
      2: calculateSm2({ ...input, rating: 2 }).interval, // pass → round(10*2.5)=25
      3: calculateSm2({ ...input, rating: 3 }).interval, // pass → round(10*2.5)=25
    });
    // Pin the concrete values too (not just self-referential)
    expect(preview[0]).toBe(1);
    expect(preview[1]).toBe(1);
    expect(preview[2]).toBe(25);
    expect(preview[3]).toBe(25);
  });

  // [Boundary] new card (repetitions=0) → preview reflects the first-rep branch
  it("[Boundary] 새 카드(repetitions=0) → pass 분기는 interval=1", () => {
    const preview = previewSm2({ easinessFactor: 2.5, interval: 0, repetitions: 0 });
    expect(preview[0]).toBe(1); // fail → 1
    expect(preview[1]).toBe(1); // fail → 1
    expect(preview[2]).toBe(1); // pass + reps0 → 1
    expect(preview[3]).toBe(1); // pass + reps0 → 1
  });

  // [Boundary] repetitions=1 → pass branches give interval 6, fail branches give 1
  it("[Boundary] repetitions=1 → pass 분기는 interval=6, fail 분기는 interval=1", () => {
    const preview = previewSm2({ easinessFactor: 2.5, interval: 50, repetitions: 1 });
    expect(preview[0]).toBe(1); // fail (q=0) → interval=1
    expect(preview[1]).toBe(1); // fail (q=2) → interval=1
    expect(preview[2]).toBe(6); // pass + reps1 → 6
    expect(preview[3]).toBe(6); // pass + reps1 → 6
  });

  // [Error] 카테고리: previewSm2는 외부 호출/IO가 없는 순수 매핑이며
  // 잘못된 rating을 받지 않는다(내부에서 0~3 고정). 따라서 예외 케이스가
  // 자연 부재 — CLAUDE.md 예외 조항(순수 함수, 분기 외부 입력 없음).
});
