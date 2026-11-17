"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Link, MoreActions } from "@os-playground/ui/icons";

import { FileBrowser } from "@/components/apps/StoreAppFiles";
import { ErrorText } from "@/components/screen/ErrorText";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { addStoreSkillAction } from "@/app/(app)/_lib/skillActions";
import { paths } from "@/lib/paths";
import { SkillTile } from "@/app/(app)/skills/_components/SkillRows";
import type { StandalonePage } from "@/app/(app)/skills/_lib/loadSkills";
import { dateLabel } from "@/app/(app)/apps/_components/appMeta";
import { AppDetailFrame, meta, MetaList, OverviewColumns } from "@/app/(app)/apps/_components/detail/AppDetail";
import { ConnectorSection, SkillSection } from "@/app/(app)/apps/_components/detail/DetailSections";

/**
 * 스토어에 게시된 독립 스킬 하나(2026-11-10, 2026-11-17 에 앱 상세의 한 모양 `AppDetailFrame` 으로 옮겼다). 개요 · 파일 두 탭이다.
 * 개요의 본문 칸은 빈 「커넥터」와 이 스킬 하나의 「스킬」, 오른쪽 칸은 만든 곳 · 분류 · 버전 · 게시일 · 추가한 곳이다.
 * 「추가」는 그 버전을 이 조직의 조직 앱 하나로 복사한다(조직 소유자만, 같은 이름이 있으면 거절).
 *
 * ⚠ **스킬 줄과 파일은 서버가 함께 읽어 넘긴다**(`skills/_lib/loadSkills.ts`). 읽지 못한 줄은 「찾을 수 없어요」, 읽지 못한 파일은 파일 탭에서 한 줄로 알린다.
 *    「추가」는 Server Action 이고 성공하면 추가한 스킬로 옮겨 간다(2026-11-12).
 */
const BACK = { label: "스킬", href: paths.skills("store") };

export function StandaloneSkillDetail({ page }: { readonly page: StandalonePage })
{
    const router = useRouter();
    const { row, files } = page;
    const [adding, startTransition] = useTransition();
    const [problem, setProblem] = useState<string | null>(null);

    if (row === undefined)
    {
        return <ScreenFrame title="스킬" back={BACK} width="content"><ErrorText>이 스킬을 찾을 수 없어요.</ErrorText></ScreenFrame>;
    }

    const add = (): void =>
    {
        setProblem(null);
        startTransition(async () =>
        {
            const sent = await addStoreSkillAction(row.id);

            if (sent.ok)
            {
                router.push(paths.skill(sent.value.skillId));
            }
            else
            {
                setProblem(sent.error);
            }
        });
    };

    return (
        <AppDetailFrame
            back={BACK}
            logo={<SkillTile />}
            name={row.name}
            subtitle={`${row.publisherName} · ${row.description}`}
            actions={(
                <>
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`${row.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-40">
                            <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(window.location.href).catch(() => undefined)}><Link aria-hidden />링크 복사</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {row.added ? <Badge variant="secondary">추가됨</Badge> : <Button disabled={adding} onClick={add}>추가</Button>}
                </>
            )}
            notice={problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            overview={(
                <>
                    <p>{row.description}</p>
                    <OverviewColumns
                        main={(
                            <>
                                <ConnectorSection rows={[]} />
                                <SkillSection rows={[{ key: row.id, name: row.name, description: row.description }]} />
                            </>
                        )}
                        aside={(
                            <MetaList
                                entries={[
                                    meta("만든 곳", row.publisherName),
                                    meta("안전과 접근", "없음"),
                                    meta("분류", row.categories.join(" · ")),
                                    meta("버전", `v${row.version}`),
                                    meta("게시일", dateLabel(row.publishedAt)),
                                    row.adds === 0 ? undefined : meta("추가한 곳", `${row.adds}곳`),
                                ]}
                            />
                        )}
                    />
                </>
            )}
            files={files === undefined ? <ErrorText>파일을 읽지 못했어요. 새로고침해 주세요.</ErrorText> : <FileBrowser files={files.files} versionLabel={`${files.name} v${files.version} · 현재 버전`} />}
        />
    );
}
