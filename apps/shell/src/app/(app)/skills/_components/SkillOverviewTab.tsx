"use client";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";

import type { SkillDetail } from "@/lib/skillsApi";

import { toolUse } from "./skillText";

/**
 * 스킬의 「개요」 탭(2026-11-08). 왼쪽은 설명, 오른쪽은 작은 버전(만든 사람 · 붙은 곳 · 도구를 쓰는지).
 *
 * ⚠ 붙은 곳은 아직 수로 세지 못한다. 붙이기 창구가 자리(팀 · 프로젝트 · 배포된 에이전트)에서 붙은 것을 주고, 스킬에서 거꾸로 세는 길이 없다.
 *    그래서 어디서 붙이는지만 적는다.
 * ⚠ 도구는 지금 버전의 파일로 가른다(`toolUse`). 마크다운 글뿐이면 「지시만 있어요」다.
 */
function Fact({ term, children }: { readonly term: string; readonly children: React.ReactNode })
{
    return (
        <div className="flex flex-col gap-0.5">
            <dt className="text-[length:var(--ui-text-xs)] text-muted-foreground">{term}</dt>
            <dd className="text-[length:var(--ui-text-sm)]">{children}</dd>
        </div>
    );
}

export function SkillOverviewTab({ detail, onVersions }: { readonly detail: SkillDetail; readonly onVersions: () => void })
{
    const current = detail.versions.find((version) => version.version === detail.current);
    const tools = current === undefined ? undefined : toolUse(current.files);

    return (
        <div className="grid gap-8 pt-4 md:grid-cols-[1fr_16rem]">
            <div className="flex flex-col gap-4">
                <p className="leading-7">{detail.description ?? "설명이 없어요."}</p>
                {detail.pending === 0
                    ? null
                    : (
                        <p className="flex flex-wrap items-center gap-2 text-[length:var(--ui-text-sm)]">
                            <Badge variant="secondary">{`제안 ${detail.pending}`}</Badge>
                            검토할 제안이 있어요.
                            <Button variant="outline" size="sm" onClick={onVersions}>버전에서 보기</Button>
                        </p>
                    )}
            </div>
            <dl aria-label="스킬 정보" className="flex h-fit flex-col gap-4 rounded-lg border border-border p-4">
                <Fact term="만든 사람">{detail.createdBy}</Fact>
                <Fact term="붙은 곳">팀 · 프로젝트 · 배포된 에이전트의 「앱 · 스킬」에서 붙여요.</Fact>
                <Fact term="도구">{tools === undefined ? "승인한 버전이 없어요." : tools.label}</Fact>
            </dl>
        </div>
    );
}
