import Link from "next/link";

import { paths } from "@/lib/paths";

export default function NotFound()
{
    return (
        <main className="flex h-svh flex-col items-center justify-center gap-3">
            <h1 className="text-[length:var(--ui-text-xl)] font-semibold">찾는 화면이 없어요</h1>
            <Link href={paths.home()} className="underline underline-offset-4">내 앱으로 가기</Link>
        </main>
    );
}
