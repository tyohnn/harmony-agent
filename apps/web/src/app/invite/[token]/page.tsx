import { Suspense } from "react";
import type { Metadata } from "next";

import { InviteScreen } from "./InviteScreen";

export const metadata: Metadata = { title: "초대" };

/** 초대 링크를 연 자리(12c). 셸 밖이다. ⚠ 토큰은 화면이 `useParams()` 로 읽으므로 `<Suspense>` 안에 둔다 */
export default function InvitePage()
{
    return <Suspense fallback={null}><InviteScreen /></Suspense>;
}
