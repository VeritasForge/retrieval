// 메뉴를 눌렀는데 다음 화면을 아직 받지 못했을 때 곧바로 보여 주는 화면.
// 이 파일이 있어야 서버 응답을 기다리는 동안에도 화면이 즉시 바뀐다.
export default function Loading() {
  return <div className="animate-pulse">로딩 중...</div>;
}
