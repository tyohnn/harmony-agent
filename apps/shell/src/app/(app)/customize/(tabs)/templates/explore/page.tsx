import type { Metadata } from "next";

import TemplatesPage from "../page";

export const metadata: Metadata = { title: "템플릿 탐색" };

/** 사용자 지정 › 팀 템플릿의 「탐색」(`/explore`, 2026-11-15). 목록 화면을 그대로 쓰고 보기만 탐색으로 정한다. 보기를 경로에 두어 미리 굽는 틀에도 「탐색」이 선택된 채 선다 */
export default function TemplatesExplorePage({ searchParams }: { readonly searchParams: Promise<Record<string, string | undefined>> })
{
    return <TemplatesPage searchParams={searchParams.then((search) => ({ ...search, view: "store" }))} />;
}
