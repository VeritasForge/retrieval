import Link from "next/link";

export function GuestSaveLink() {
  return (
    <Link href="/join" className="underline underline-offset-2">
      기록 저장하기
    </Link>
  );
}
