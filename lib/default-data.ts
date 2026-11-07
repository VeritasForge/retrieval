/**
 * 기본 카테고리 및 전략 상수.
 * 서버 시드(db/seed-defaults.ts)와 브라우저 게스트 저장소(lib/guest/store.ts)가 함께 쓴다.
 * DB 의존성이 없어 클라이언트 번들에 안전하게 포함된다.
 */

export const DEFAULT_CATEGORIES = [
  { name: "독서", iconName: "menu_book", colorHex: "10B981", displayOrder: 0 },
  { name: "알고리즘", iconName: "code", colorHex: "6366F1", displayOrder: 1 },
  { name: "강의", iconName: "school", colorHex: "F59E0B", displayOrder: 2 },
  { name: "메모", iconName: "description", colorHex: "F43F5E", displayOrder: 3 },
  { name: "CS", iconName: "cpu", colorHex: "8B5CF6", displayOrder: 4 },
  { name: "System Design", iconName: "network", colorHex: "0EA5E9", displayOrder: 5 },
] as const;

export const DEFAULT_STRATEGIES = [
  { name: "에빙하우스 (표준)", type: "fixed" as const, intervals: [1, 3, 7, 14, 30] },
  { name: "피보나치 (자연)", type: "fixed" as const, intervals: [1, 2, 3, 5, 8, 13] },
  { name: "단기 집중 (스피드)", type: "fixed" as const, intervals: [1, 3, 6, 10] },
  { name: "SM-2 (적응형)", type: "sm2" as const, intervals: null },
] as const;
