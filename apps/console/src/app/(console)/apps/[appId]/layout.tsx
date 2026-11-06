import { Suspense } from "react";

import { ScreenPending } from "@/components/screen/ScreenPending";

import { AppFrameFromParams } from "../_components/AppFrameFromParams";

/** 앱 하나의 화면들(7d). 앱 번호는 요청 시점 값이라 `<Suspense>` 안쪽에서 읽는다 */
export default function AppLayout({ children, params }: { readonly children: React.ReactNode; readonly params: Promise<{ appId: string }> })
{
    return <Suspense fallback={<ScreenPending />}><AppFrameFromParams params={params}>{children}</AppFrameFromParams></Suspense>;
}
