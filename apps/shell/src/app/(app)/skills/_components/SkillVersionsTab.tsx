"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ErrorText } from "@/components/screen/ErrorText";
import { addSkillVersionAction, decideSkillVersionAction } from "@/app/(app)/_lib/skillActions";
import { addSkillVersion, type SkillDetail, type SkillSource, type SkillVersionRow } from "@/lib/skillsApi";

import { SkillFolderPicker } from "./SkillFolderPicker";
import { SkillFolderView } from "./SkillFolderView";
import { SkillReviewBadge, SkillReviewNote } from "./SkillReviewNote";

/**
 * 스킬의 「버전」 탭. 맨 위에 새 버전 업로드, 그 아래 지금의 버전 목록(승인 · 제안 · 거절 · 점검 결과 · 파일과 앞 버전과 비교한 바뀜).
 *
 * ⚠ 버전은 폴더다(2026-11-07). 버전을 펴면 파일 나무와 미리보기가 서고, 앞 버전과 비교해 바뀐 파일에 표시를 단다. 지금 버전과 기다리는 제안은 처음부터 펴 둔다.
 * ⚠ 새 버전은 폴더를 선택하거나 `SKILL.md` 텍스트만 고쳐 올린다. 텍스트만 고치면 `SKILL.md` 하나뿐인 폴더가 된다(앞 버전의 다른 파일은 따라오지 않는다).
 * ⚠ 사람이 업로드한 버전은 곧바로 서고 에이전트가 업로드한 버전은 제안이다. 제안을 정하는 일은 스킬을 만든 사람과 조직 소유자만 한다. 다른 사람이 누르면 이유가 표시된다.
 * ⚠ 텍스트 하나로 업로드와 승인 · 거절은 Server Action 이고 끝나면 서버가 상세를 다시 그린다(2026-11-12). 폴더로 올리는 경우는 바이트 몸이 액션의 몸 한도를 넘을 수 있어
 *    브라우저가 창구를 그대로 호출하고 끝나면 `router.refresh()` 한다(큰 몸 예외 — 서명한 업로드 주소로 옮길 몫).
 * ⚠ 버전마다 리뷰어의 점검 결과를 단다(2026-11-07). 에이전트의 제안은 점검을 지나면 리뷰어가 승인한 버전이 되고, 걸리면 이유와 함께 사람이 정하기를 기다린다.
 */
const STATUS = {
    approved: { label: "승인", tone: "success" },
    proposed: { label: "제안", tone: "info" },
    rejected: { label: "거절", tone: "danger" },
} as const;

export function SkillVersionsTab({ detail }: { readonly detail: SkillDetail })
{
    const id = detail.id;
    const router = useRouter();
    const [draft, setDraft] = useState<string | null>(null);
    const [folder, setFolder] = useState<Extract<SkillSource, { kind: "folder" }> | null>(null);
    const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, startTransition] = useTransition();

    /** `browser` 는 브라우저가 창구를 호출한 길(폴더 업로드)이라 끝나면 직접 다시 그린다. 액션은 안에서 다시 그린다 */
    const run = (work: () => Promise<{ readonly ok: boolean; readonly error?: string }>, after?: () => void, browser = false): void =>
    {
        setProblem(null);
        startTransition(async () =>
        {
            const sent = await work();

            if (!sent.ok)
            {
                setProblem(sent.error ?? "저장하지 못했어요. 잠시 뒤에 다시 해 주세요.");
            }
            else
            {
                after?.();
            }

            if (browser)
            {
                router.refresh();
            }
        });
    };

    const current = detail.versions.find((version) => version.version === detail.current);
    const text = draft ?? current?.content ?? "";
    const open = (version: SkillVersionRow): boolean => shown.has(version.version) !== (version.version === detail.current || version.status === "proposed");
    const toggle = (version: number): void => setShown((now) => (now.has(version) ? new Set([...now].filter((each) => each !== version)) : new Set([...now, version])));
    /** 비교할 앞 버전. 번호가 바로 앞인 버전이다(제안 · 거절도 버전이라 그대로 비교한다) */
    const before = (version: number): SkillVersionRow | undefined => detail.versions.find((each) => each.version === version - 1);
    const onlyEntry = (current?.files.length ?? 1) <= 1;

    return (
        <div className="flex flex-col gap-6 pt-4">
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            {detail.archived
                ? null
                : (
                    <Field>
                        <FieldLabel htmlFor="skill-next">새 버전 업로드</FieldLabel>
                        <SkillFolderPicker label="새 버전 폴더" folder={folder} onFolder={setFolder} disabled={busy} />
                        {folder === null ? <Textarea id="skill-next" rows={12} className="font-mono text-[length:var(--ui-text-sm)]" value={text} onChange={(event) => setDraft(event.target.value)} /> : null}
                        <FieldDescription>
                            {folder !== null
                                ? "선택한 폴더가 새 버전이 돼요. 업로드하면 곧바로 지금 버전이 돼요."
                                : onlyEntry
                                    ? "업로드하면 곧바로 지금 버전이 돼요. SKILL.md 맨 앞 이름은 스킬 이름과 같아야 해요."
                                    : "텍스트만 고쳐 업로드하면 SKILL.md 하나뿐인 버전이 돼요. 다른 파일까지 두려면 폴더를 선택해 주세요."}
                        </FieldDescription>
                        <div className="flex gap-2">
                            <Button
                                disabled={busy || (folder === null && text === (current?.content ?? ""))}
                                onClick={() => run(
                                    () => (folder === null ? addSkillVersionAction(id, text) : addSkillVersion(id, folder)),
                                    () =>
                                    {
                                        setDraft(null);
                                        setFolder(null);
                                    },
                                    folder !== null,
                                )}
                            >
                                버전 업로드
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
                                        되실행하기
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
                                            <Button size="sm" disabled={busy} aria-label={`버전 ${version.version} 승인`} onClick={() => run(() => decideSkillVersionAction(id, version.version, "approved"))}>승인</Button>
                                            <Button size="sm" variant="outline" disabled={busy} aria-label={`버전 ${version.version} 거절`} onClick={() => run(() => decideSkillVersionAction(id, version.version, "rejected"))}>거절</Button>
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
        </div>
    );
}
