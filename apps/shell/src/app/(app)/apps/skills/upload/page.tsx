import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";
import { ScreenPending } from "@/components/screen/ScreenFrame";

import { SkillUploadScreen } from "../../../skills/_components/SkillUploadScreen";

export const metadata: Metadata = { title: "스킬 업로드" };

type Search = Promise<{ app?: string }>;

/**
 * 스킬 파일(`.md` · `.zip` · `.skill`)을 올려 조직의 스킬로 더한다. 조직 앱의 「스킬 추가」 › 「스킬 업로드」가 `?app=` 을 싣고 온다(2026-11-16).
 * ⚠ `searchParams` 는 `<Suspense>` 안의 서버 컴포넌트가 기다린다(`.claude/rules/next-react.md`)
 */
export default function SkillUploadPage({ searchParams }: { readonly searchParams: Search })
{
    return <PageTransition><Suspense fallback={<ScreenPending title="스킬 업로드" />}><Upload searchParams={searchParams} /></Suspense></PageTransition>;
}

async function Upload({ searchParams }: { readonly searchParams: Search })
{
    const { app } = await searchParams;

    return <SkillUploadScreen appId={app === undefined || app === "" ? undefined : app} />;
}
