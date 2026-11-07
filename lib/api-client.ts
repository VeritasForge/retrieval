import { handleGuestRequest } from "@/lib/guest/api";

let guestMode = false;

export function setGuestMode(on: boolean): void {
  guestMode = on;
}

export function isGuestMode(): boolean {
  return guestMode;
}

/** 화면이 서버를 부르는 단일 지점. 게스트 모드이면 브라우저 저장소가 응답한다. */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  if (!guestMode) {
    return init === undefined ? fetch(input) : fetch(input, init);
  }
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
  const { status, body: resBody } = handleGuestRequest(init?.method ?? "GET", input, body);
  return new Response(JSON.stringify(resBody), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
