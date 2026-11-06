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

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { addSkillVersion, archiveSkill, decideSkillVersion, skillDetail, type SkillDetail } from "@/lib/attachApi";
import { paths } from "@/lib/paths";
import { ScreenPending } from "@/components/screen/ScreenPending";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 앱 › 스킬 하나. 지금 판과 판의 목록, 새 판 올리기, 기다리는 제안을 승인하거나 거절하기, 보관.
 *
 * ⚠ 사람이 올린 판은 곧바로 서고 에이전트가 올린 판은 제안이다. 제안을 정하는 일은 스킬을 만든 사람과 조직 소유자만 한다. 다른 사람이 누르면 까닭이 뜬다.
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
        return <ScreenPending />;
    }

    const current = detail.versions.find((version) => version.version === detail.current);
    const text = draft ?? current?.content ?? "";

    return (
        <ScreenFrame title={detail.name} actions={detail.archived ? <Badge variant="secondary">보관됨</Badge> : <Button variant="outline" onClick={() => setArchiving(true)}>보관</Button>}>
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{detail.createdBy} 님이 만들었어요. 붙인 곳은 팀 · 프로젝트 · 배포의 「앱 · 스킬」에서 정해요.</p>
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            {detail.archived
                ? null
                : (
                    <Field>
                        <FieldLabel htmlFor="skill-next">새 버전 올리기</FieldLabel>
                        <Textarea id="skill-next" rows={12} className="font-mono text-[length:var(--ui-text-sm)]" value={text} onChange={(event) => setDraft(event.target.value)} />
                        <FieldDescription>올리면 곧바로 지금 버전이 돼요. 맨 앞의 name은 스킬 이름과 같아야 해요.</FieldDescription>
                        <div className="flex gap-2">
                            <Button disabled={busy || text === (current?.content ?? "")} onClick={() => run(() => addSkillVersion(id, text), () => setDraft(null))}>버전 올리기</Button>
                            {draft === null ? null : <Button variant="ghost" onClick={() => setDraft(null)}>되돌리기</Button>}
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
                                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{version.authoredBy.name}{version.authoredBy.type === "instance" ? " (에이전트)" : ""} · {version.description}</span>
                                {version.status === "proposed" && !detail.archived
                                    ? (
                                        <div className="ml-auto flex gap-1">
                                            <Button size="sm" disabled={busy} aria-label={`버전 ${version.version} 승인`} onClick={() => run(() => decideSkillVersion(id, version.version, "approved"))}>승인</Button>
                                            <Button size="sm" variant="outline" disabled={busy} aria-label={`버전 ${version.version} 거절`} onClick={() => run(() => decideSkillVersion(id, version.version, "rejected"))}>거절</Button>
                                        </div>
                                    )
                                    : null}
                            </div>
                            {version.status === "proposed" ? <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-muted/40 px-3 py-2 font-mono text-[length:var(--ui-text-xs)]">{version.content}</pre> : null}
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
