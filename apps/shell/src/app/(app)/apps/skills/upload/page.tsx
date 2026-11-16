import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenPending } from "@/components/screen/ScreenFrame";

import { SkillUploadScreen } from "../../../skills/_components/SkillUploadScreen";

export const metadata: Metadata = { title: "스킬 업로드" };

/** 스킬 파일(`.md` · `.zip` · `.skill`)을 올려 조직의 스킬로 더한다. 「+ 추가」 메뉴의 「스킬 업로드」가 온다 */
export default function SkillUploadPage()
{
    return <PageTransition><Suspense fallback={<ScreenPending title="스킬 업로드" />}><SkillUploadScreen /></Suspense></PageTransition>;
}
