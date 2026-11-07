import { today } from "@/lib/utils";
import { readGuestData } from "./store";
import {
  buildHistoryResponse,
  buildReviewsResponse,
  buildStatisticsResponse,
} from "./queries";
import {
  completeReview,
  createCategory,
  createTask,
  deleteCategory,
  deleteTask,
  getTask,
  reorderCategories,
  resetReview,
  updateCategory,
  updateTask,
  type GuestResponse,
} from "./mutations";

export type { GuestResponse };

/** 화면에 잠긴 SM-2를 보여 주려고 GET /api/strategies 응답 끝에 붙이는 가짜 항목의 id. */
export const GUEST_SM2_PLACEHOLDER_ID = "guest-locked-sm2";

const FORBIDDEN: GuestResponse = { status: 403, body: { error: "게스트는 사용할 수 없습니다" } };
const NOT_FOUND: GuestResponse = { status: 404, body: { error: "Not found" } };

function usesLockedSm2(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    (body as Record<string, unknown>).strategyId === GUEST_SM2_PLACEHOLDER_ID
  );
}

function listStrategies(): GuestResponse {
  const sm2 = {
    id: GUEST_SM2_PLACEHOLDER_ID,
    userId: "guest",
    name: "SM-2 (적응형)",
    type: "sm2",
    intervals: null,
    isDefault: true,
    createdAt: new Date(0).toISOString(),
  };
  return { status: 200, body: [...readGuestData().strategies, sm2] };
}

/** 로그인 없는 방문자의 /api/* 요청을 브라우저 저장소로 처리한다. */
export function handleGuestRequest(method: string, url: string, body: unknown): GuestResponse {
  const parsedUrl = new URL(url, "http://guest.local");
  const [api, resource, id, action, ...rest] = parsedUrl.pathname.split("/").filter(Boolean);
  if (api !== "api" || rest.length > 0) return NOT_FOUND;
  const m = method.toUpperCase();
  const query = parsedUrl.searchParams;

  switch (resource) {
    case "reviews":
      if (m === "GET" && !id) return { status: 200, body: buildReviewsResponse(readGuestData(), today()) };
      if (m === "POST" && id && action === "complete") return completeReview(id, body);
      if (m === "POST" && id && action === "reset") return resetReview(id, today());
      break;
    case "history":
      if (m === "GET" && !id) {
        const page = Number.parseInt(query.get("page") ?? "1", 10) || 1;
        return { status: 200, body: buildHistoryResponse(readGuestData(), page, query.get("date")) };
      }
      break;
    case "statistics":
      if (m === "GET" && !id) {
        return {
          status: 200,
          body: buildStatisticsResponse(
            readGuestData(),
            query.get("year"),
            today(),
            new Date().getFullYear(),
          ),
        };
      }
      break;
    case "categories":
      if (action) break;
      if (!id) {
        if (m === "GET") {
          const sorted = [...readGuestData().categories].sort((a, b) => a.displayOrder - b.displayOrder);
          return { status: 200, body: sorted };
        }
        if (m === "POST") return createCategory(body);
      } else if (id === "reorder") {
        if (m === "POST") return reorderCategories(body);
      } else if (m === "PATCH") return updateCategory(id, body);
      else if (m === "DELETE") return deleteCategory(id);
      break;
    case "strategies":
      if (action) break;
      if (!id && m === "GET") return listStrategies();
      if ((!id && m === "POST") || (id && (m === "PATCH" || m === "DELETE"))) return FORBIDDEN;
      break;
    case "url-metadata":
      return FORBIDDEN;
    case "tasks":
      if (action) break;
      if (!id) {
        if (m === "GET") return { status: 200, body: readGuestData().tasks };
        if (m === "POST") return usesLockedSm2(body) ? FORBIDDEN : createTask(body);
      } else if (m === "GET") return getTask(id);
      else if (m === "PATCH") return usesLockedSm2(body) ? FORBIDDEN : updateTask(id, body);
      else if (m === "DELETE") return deleteTask(id);
      break;
  }
  return NOT_FOUND;
}
