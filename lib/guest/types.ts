/**
 * 게스트(비로그인) 데이터 타입. 서버 테이블의 모든 컬럼을 그대로 가진다.
 * userId는 항상 "guest", 시각 컬럼은 ISO 문자열, date 컬럼은 YYYY-MM-DD.
 */

export type GuestCategory = {
  id: string;
  userId: "guest";
  name: string;
  iconName: string;
  colorHex: string;
  displayOrder: number;
  isDefault: boolean;
  createdAt: string;
};

export type GuestStrategy = {
  id: string;
  userId: "guest";
  name: string;
  type: "fixed";
  intervals: number[];
  isDefault: boolean;
  createdAt: string;
};

export type GuestTask = {
  id: string;
  userId: "guest";
  categoryId: string;
  strategyId: string;
  title: string;
  studyDate: string;
  level: number;
  easinessFactor: number;
  interval: number;
  repetitions: number;
  graduated: boolean;
  graduatedAt: string | null;
  createdAt: string;
};

export type GuestReview = {
  id: string;
  userId: "guest";
  taskId: string;
  scheduledDate: string;
  reviewOrder: number;
  status: "pending" | "completed" | "skipped";
  rating: number | null;
  completedAt: string | null;
  createdAt: string;
};

export type GuestData = {
  version: 1;
  guestId: string;
  firstUsedAt: string | null;
  categories: GuestCategory[];
  strategies: GuestStrategy[];
  tasks: GuestTask[];
  reviews: GuestReview[];
  dismissed: { firstSessionCard: boolean; expiryModal: boolean };
};
