import { Suspense } from "react";
import type { Metadata } from "next";

import { FilesPending, FilesTab } from "../../_components/FilesTab";
import { filesOf, pathOfSegments } from "../../_lib/appDetail";
import { loadAppDetail } from "../../_lib/loadAppDetail";

export const metadata: Metadata = { title: "앱 파일" };

type Params = Promise<{ id: string; path?: ReadonlyArray<string> }>;

/**
 * 앱 상세의 「파일」 탭(`/apps/<번호>/files`)과 연 파일(`/apps/<번호>/files/skills/<이름>/SKILL.md`).
 * 조직 앱은 스킬의 파일을 열면 그 스킬을 고치는 자리가 함께 선다(`OrgSkillPane`).
 * ⚠ `params` 는 `<Suspense>` 안의 서버 컴포넌트가 기다린다.
 */
export default function Page({ params }: { readonly params: Params })
{
    return <Suspense fallback={<FilesPending />}><Files params={params} /></Suspense>;
}

async function Files({ params }: { readonly params: Params })
{
    const { id, path } = await params;
    const detail = await loadAppDetail(id);

    if (detail.kind === "missing")
    {
        return null;
    }

    const set = filesOf(detail);

    if (set === undefined)
    {
        return <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 앱에는 파일이 없어요.</p>;
    }

    return (
        <FilesTab
            id={id}
            set={set}
            path={pathOfSegments(path)}
            {...(detail.kind === "org" ? { org: { skills: detail.skills, canAdd: detail.page.detail.canAddSkills } } : {})}
        />
    );
}
