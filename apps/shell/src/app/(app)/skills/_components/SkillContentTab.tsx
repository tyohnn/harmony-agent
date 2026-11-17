"use client";

import { useState } from "react";

import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import type { SkillDetail } from "@/lib/skillsApi";

import { SkillFolderView } from "./SkillFolderView";
import { versionOption } from "./skillText";

/**
 * 스킬의 「내용」 탭(2026-11-08). 위에 버전 선택(「v3 · 지금」, 새것이 위), 아래에 왼쪽 파일 나무와 오른쪽 파일 보기.
 *
 * ⚠ 처음에는 지금 버전을 편다(승인한 버전이 없으면 가장 새 버전). 선택한 버전을 앞 버전과 비교한 바뀜이 나무에 달린다.
 */
export function SkillContentTab({ detail }: { readonly detail: SkillDetail })
{
    const latest = detail.versions.at(-1)?.version;
    const [picked, setPicked] = useState<number | null>(null);
    const version = picked ?? detail.current ?? latest;
    const shown = detail.versions.find((each) => each.version === version);

    if (shown === undefined)
    {
        return <p className="pt-6 text-[length:var(--ui-text-sm)] text-muted-foreground">아직 업로드한 버전이 없어요.</p>;
    }

    return (
        <div className="flex flex-col gap-4 pt-4">
            <div>
                <NativeSelect aria-label="버전" value={String(shown.version)} onChange={(event) => setPicked(Number(event.target.value))}>
                    {[...detail.versions].reverse().map((each) => <NativeSelectOption key={each.version} value={String(each.version)}>{versionOption(each, detail.current)}</NativeSelectOption>)}
                </NativeSelect>
            </div>
            <SkillFolderView
                key={shown.version}
                skillId={detail.id}
                version={shown.version}
                files={shown.files}
                before={detail.versions.find((each) => each.version === shown.version - 1)?.files}
            />
        </div>
    );
}
