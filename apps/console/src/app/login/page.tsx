import { Suspense } from "react";
import type { Metadata } from "next";

import { LoginScreen } from "./LoginScreen";

export const metadata: Metadata = { title: "로그인" };

/** 로그인. 셸 밖의 화면이다. ⚠ 돌아갈 곳(`?next=`)은 화면이 `useSearchParams()` 로 읽으므로 `<Suspense>` 안에 둔다 */
export default function LoginPage()
{
    return <Suspense fallback={null}><LoginScreen /></Suspense>;
}
