import { apiFetch } from "@/lib/api-client";

/**
 * 공용 SWR fetcher.
 * 키(URL)를 받아 JSON 응답을 반환. 4xx/5xx는 throw하여 SWR이 error로 표면화.
 */
export const fetcher = async <T = unknown>(url: string): Promise<T> => {
  const res = await apiFetch(url);
  if (!res.ok) {
    throw new Error(`Fetch failed: ${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
};
