"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { EmptyState } from "@os-playground/blocks/empty-state";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ScreenFrame, ScreenPending } from "@/components/screen/ScreenFrame";
import { addSkillVersion, archiveSkill, decideSkillVersion, skillDetail, type SkillDetail, type SkillSource, type SkillVersionRow } from "@/lib/attachApi";
import { paths } from "@/lib/paths";
import { ErrorText } from "@/components/screen/ErrorText";
import { PendingLines, PendingSection } from "@/components/screen/Pending";

import { SkillFolderPicker } from "./SkillFolderPicker";
import { SkillFolderView } from "./SkillFolderView";
import { SkillReviewBadge, SkillReviewNote } from "./SkillReviewNote";

/**
 * 앱 › 스킬 하나. 지금 판과 판의 목록, 새 버전 올리기, 기다리는 제안을 승인하거나 거절하기, 보관.
 *
 * ⚠ 판은 폴더다(2026-11-07). 판을 펴면 파일 나무와 미리보기가 서고, 앞 판과 견줘 바뀐 파일에 표시를 단다. 지금 판과 기다리는 제안은 처음부터 펴 둔다.
 * ⚠ 새 판은 폴더를 고르거나 `SKILL.md` 글만 고쳐 올린다. 글만 고치면 `SKILL.md` 하나뿐인 폴더가 된다(앞 판의 다른 파일은 따라오지 않는다).
 * ⚠ 사람이 올린 판은 곧바로 서고 에이전트가 올린 판은 제안이다. 제안을 정하는 일은 스킬을 만든 사람과 조직 소유자만 한다. 다른 사람이 누르면 까닭이 뜬다.
 * ⚠ 판마다 리뷰어의 점검 결과를 단다(2026-11-07). 에이전트의 제안은 점검을 지나면 리뷰어가 승인한 판이 되고, 걸리면 까닭과 함께 사람이 정하기를 기다린다.
 * ⚠ 보관하면 붙인 곳에서 모두 떨어지고 새 판도 받지 않는다. 이름은 다시 쓸 수 없다.
 */
const STATUS = {
    approved: { label: "승인", tone: "success" },
    proposed: { label: "제안", tone: "info" },
    rejected: { label: "거절", tone: "danger" },
} as const;

export function SkillScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const [detail, setDetail] = useState<SkillDetail | undefined | null>(null);
    const [draft, setDraft] = useState<string | null>(null);
    const [folder, setFolder] = useState<Extract<SkillSource, { kind: "folder" }> | null>(null);
    const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [archiving, setArchiving] = useState(false);

    const load = useCallback((): void =>
    {
        void skillDetail(id).then((sent) => setDetail(sent.ok ? sent.value : sent.status === 404 ? undefined : null));
    }, [id]);

    useEffect(load, [load]);

    const run = (work: () => Promise<{ readonly ok: boolean; readonly error?: string }>, after?: () => void): void =>
    {
        setBusy(true);
        setProblem(null);
        void work().then((sent) =>
        {
            setBusy(false);

            if (!sent.ok)
            {
                setProblem(sent.error ?? "저장하지 못했어요. 잠시 뒤에 다시 해 주세요.");
            }
            else
            {
                after?.();
            }

            load();
        });
    };

    if (detail === undefined)
    {
        return <ScreenFrame title="스킬"><EmptyState title="스킬이 없어요" description="지워졌거나 볼 수 없는 스킬이에요." action={<Button nativeButton={false} render={<Link href={paths.skills()} />}>모든 스킬 보기</Button>} /></ScreenFrame>;
    }

    if (detail === null)
    {
        return <SkillScreenPending />;
    }

    const current = detail.versions.find((version) => version.version === detail.current);
    const text = draft ?? current?.content ?? "";
    const open = (version: SkillVersionRow): boolean => shown.has(version.version) !== (version.version === detail.current || version.status === "proposed");
    const toggle = (version: number): void => setShown((now) => (now.has(version) ? new Set([...now].filter((each) => each !== version)) : new Set([...now, version])));
    /** 견줄 앞 판. 번호가 바로 앞인 판이다(제안 · 거절도 판이라 그대로 견준다) */
    const before = (version: number): SkillVersionRow | undefined => detail.versions.find((each) => each.version === version - 1);
    const onlyEntry = (current?.files.length ?? 1) <= 1;

    return (
        <ScreenFrame title={detail.name} actions={detail.archived ? <Badge variant="secondary">보관됨</Badge> : <Button variant="outline" onClick={() => setArchiving(true)}>보관</Button>}>
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{detail.createdBy} 님이 만들었어요. 붙인 곳은 팀 · 프로젝트 · 배포의 「앱 · 스킬」에서 정해요.</p>
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            {detail.archived
                ? null
                : (
                    <Field>
                        <FieldLabel htmlFor="skill-next">새 버전 올리기</FieldLabel>
                        <SkillFolderPicker label="새 버전 폴더" folder={folder} onFolder={setFolder} disabled={busy} />
                        {folder === null ? <Textarea id="skill-next" rows={12} className="font-mono text-[length:var(--ui-text-sm)]" value={text} onChange={(event) => setDraft(event.target.value)} /> : null}
                        <FieldDescription>
                            {folder !== null
                                ? "고른 폴더가 새 버전이 돼요. 올리면 곧바로 지금 버전이 돼요."
                                : onlyEntry
                                    ? "올리면 곧바로 지금 버전이 돼요. 맨 앞의 name은 스킬 이름과 같아야 해요."
                                    : "글만 고쳐 올리면 SKILL.md 하나뿐인 버전이 돼요. 다른 파일까지 두려면 폴더를 골라 주세요."}
                        </FieldDescription>
                        <div className="flex gap-2">
                            <Button
                                disabled={busy || (folder === null && text === (current?.content ?? ""))}
                                onClick={() => run(() => addSkillVersion(id, folder ?? { kind: "text", content: text }), () =>
                                {
                                    setDraft(null);
                                    setFolder(null);
                                })}
                            >
                                버전 올리기
                            </Button>
                            {draft === null && folder === null
                                ? null
                                : (
                                    <Button
                                        variant="ghost"
                                        onClick={() =>
                                        {
                                            setDraft(null);
                                            setFolder(null);
                                        }}
                                    >
                                        되돌리기
                                    </Button>
                                )}
                        </div>
                    </Field>
                )}
            <ul aria-label="버전" className="flex flex-col gap-2">
                {[...detail.versions].reverse().map((version) => (
                    <li key={version.version} data-version={version.version}>
                        <Card className="gap-2 px-4 py-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium">{`v${version.version}`}</span>
                                <StatusBadge tone={STATUS[version.status].tone} label={STATUS[version.status].label} />
                                {version.version === detail.current ? <Badge>지금 버전</Badge> : null}
                                <SkillReviewBadge review={version.review} />
                                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                                    {version.authoredBy.name}{version.authoredBy.type === "instance" ? " (에이전트)" : ""}
                                    {version.status === "approved" && version.decidedBy === undefined && version.review?.status === "passed" ? " · 리뷰어가 승인" : ""}
                                    {` · ${version.description}`}
                                </span>
                                <div className="ml-auto flex gap-1">
                                    <Button size="sm" variant="ghost" aria-expanded={open(version)} aria-label={`버전 ${version.version} 파일 ${open(version) ? "접기" : "보기"}`} onClick={() => toggle(version.version)}>{open(version) ? "접기" : `파일 ${version.files.length}개`}</Button>
                                </div>
                                {version.status === "proposed" && !detail.archived
                                    ? (
                                        <div className="flex gap-1">
                                            <Button size="sm" disabled={busy} aria-label={`버전 ${version.version} 승인`} onClick={() => run(() => decideSkillVersion(id, version.version, "approved"))}>승인</Button>
                                            <Button size="sm" variant="outline" disabled={busy} aria-label={`버전 ${version.version} 거절`} onClick={() => run(() => decideSkillVersion(id, version.version, "rejected"))}>거절</Button>
                                        </div>
                                    )
                                    : null}
                            </div>
                            <SkillReviewNote version={version} />
                            {open(version) ? <SkillFolderView skillId={id} version={version.version} files={version.files} before={before(version.version)?.files} /> : null}
                        </Card>
                    </li>
                ))}
            </ul>
            <AlertDialog open={archiving} onOpenChange={setArchiving}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>스킬을 보관할까요?</AlertDialogTitle>
                        <AlertDialogDescription>보관하면 붙인 곳에서 모두 떨어지고 새 버전도 올릴 수 없어요. 이름은 다시 쓸 수 없어요.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => run(() => archiveSkill(id), () => router.push(paths.skills()))}>보관하기</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </ScreenFrame>
    );
}

/** 스킬을 기다리는 동안의 화면. 같은 머리와 「보관」 단추가 서고, 만든 사람 줄과 버전 자리만 막대다 */
export function SkillScreenPending()
{
    return (
        <ScreenPending actions={<Button variant="outline" disabled>보관</Button>}>
            <PendingLines lines={1} className="text-[length:var(--ui-text-sm)]" />
            <PendingSection blocks={2} />
        </ScreenPending>
    );
}
