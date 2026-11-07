import { apiFetch, isGuestMode } from "@/lib/api-client";

/**
 * 공용 SWR fetcher.
 * 키(URL)를 받아 JSON 응답을 반환. 4xx/5xx는 throw하여 SWR이 error로 표면화.
 * 로그인 사용자의 세션이 만료되어 401이 오면 로그인 화면으로 보낸다(오류는 그대로 던진다).
 * 화면 이동만으로는 레이아웃이 다시 그려지지 않아 게스트 모드로 바뀌지 않기 때문이다.
 * 게스트 모드에서는 브라우저 저장소가 응답하므로 401이 생기지 않는다.
 */
export const fetcher = async <T = unknown>(url: string): Promise<T> => {
  const res = await apiFetch(url);
  if (!res.ok) {
    if (res.status === 401 && !isGuestMode()) {
      window.location.assign("/login");
    }
    throw new Error(`Fetch failed: ${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
};
