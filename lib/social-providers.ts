// 소셜 로그인 제공자 목록. 브라우저 코드(로그인 버튼)에서도 import되므로 서버 전용 모듈을 import하지 않는다.
export const SOCIAL_PROVIDERS = [{ id: "kakao", label: "카카오 로그인" }] as const;

export type SocialProviderId = (typeof SOCIAL_PROVIDERS)[number]["id"];

export function isSocialProviderId(value: string): value is SocialProviderId {
  return SOCIAL_PROVIDERS.some((provider) => provider.id === value);
}
