"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { MoreActions } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { archiveSkillAction, withdrawListingAction } from "@/app/(app)/_lib/skillActions";
import { SkillPublishDialog } from "@/app/(app)/skills/_components/SkillPublishDialog";
import { toolUse } from "@/app/(app)/skills/_components/skillText";
import { SkillVersionsTab } from "@/app/(app)/skills/_components/SkillVersionsTab";
import type { OrgSkillEntry } from "@/app/(app)/skills/_lib/loadSkills";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "@/app/(app)/agents/_components/labels";

/**
 * 조직 앱의 스킬 하나를 고치는 자리(2026-11-17, 옛 스킬 편집기 `/apps/skills/<번호>` 를 「파일」 탭의 오른쪽 칸으로 옮겼다). 그 스킬의 파일을 열면 미리보기 밑에 선다.
 *
 * - 머리: 스킬 이름 · 회색 「만든 사람 · vN · 고친 때」 · 스토어의 게시 상태 · `···`(스토어에 업로드 / 스토어에서 게시 취소 · 보관하기).
 * - 설명 · 도구를 쓰는지(지금 버전의 파일로 가른다) · 검토할 제안의 수, 그 밑에 버전(새 버전 업로드 · 승인 · 거절 · 버전마다의 파일과 앞 버전과 견준 바뀜, `SkillVersionsTab`).
 *
 * ⚠ 보관하면 붙인 곳에서 모두 떨어지고 새 버전도 받지 않는다. 이름은 다시 쓸 수 없다. 보관한 뒤에는 이 앱의 「파일」 탭 처음으로 간다.
 * ⚠ 바꾸기는 Server Action 이고 끝나면 서버가 앱 상세를 다시 그린다(폴더 업로드는 브라우저가 창구를 호출하고 `router.refresh()`).
 */
export function OrgSkillPane({ appId, entry }: { readonly appId: string; readonly entry: OrgSkillEntry })
{
    const router = useRouter();
    const now = useNowOnce();
    const { detail, listing } = entry;
    const [problem, setProblem] = useState<string | null>(null);
    const [archiving, setArchiving] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [, startTransition] = useTransition();
    const latest = detail.versions.at(-1);
    const current = detail.versions.find((version) => version.version === detail.current);
    const subtitle = [detail.createdBy, detail.current === undefined ? undefined : `v${detail.current}`, latest === undefined ? undefined : since(latest.authoredAt, now)].filter((part) => part !== undefined && part !== "").join(" · ");

    const archive = (): void =>
    {
        setProblem(null);
        startTransition(async () =>
        {
            const sent = await archiveSkillAction(detail.id, false);

            if (sent.ok)
            {
                router.push(paths.appFiles(appId));
            }
            else
            {
                setProblem(sent.error);
            }
        });
    };

    return (
        <section aria-label={`${detail.name} 스킬`} data-org-skill={detail.name} className="flex flex-col gap-4 border-t pt-6">
            <div className="flex items-start gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <h2 className="flex flex-wrap items-center gap-2 font-medium">
                        {detail.name}
                        {detail.archived ? <Badge variant="secondary">보관됨</Badge> : null}
                        {listing === undefined ? null : <Badge variant="secondary">{listing.status === "submitted" ? "스토어 심사 중" : "스토어에 게시됨"}</Badge>}
                    </h2>
                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{subtitle}</p>
                </div>
                {detail.archived
                    ? null
                    : (
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${detail.name} 스킬 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                {listing === undefined
                                    ? <DropdownMenuItem onClick={() => setPublishing(true)}>스토어에 업로드</DropdownMenuItem>
                                    : <DropdownMenuItem onClick={() => startTransition(async () => { await withdrawListingAction(listing.id); })}>스토어에서 게시 취소</DropdownMenuItem>}
                                <DropdownMenuItem variant="destructive" onClick={() => setArchiving(true)}>보관하기</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
            </div>
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            {detail.description === undefined || detail.description === "" ? null : <p className="text-[length:var(--ui-text-sm)] leading-6">{detail.description}</p>}
            {current === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{`도구 · ${toolUse(current.files).label}`}</p>}
            {detail.pending === 0 ? null : <p className="flex items-center gap-2 text-[length:var(--ui-text-sm)]"><Badge variant="secondary">{`검토할 제안 ${detail.pending}개`}</Badge></p>}
            <SkillVersionsTab detail={detail} />
            <SkillPublishDialog skillId={detail.id} open={publishing} onOpenChange={setPublishing} />
            <AlertDialog open={archiving} onOpenChange={setArchiving}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>스킬을 보관할까요?</AlertDialogTitle>
                        <AlertDialogDescription>보관하면 쓰던 곳에서 빠지고 새 버전을 올릴 수 없어요. 이름도 다시 쓸 수 없어요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={archive}>보관하기</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </section>
    );
}
