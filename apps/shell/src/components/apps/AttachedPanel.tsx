"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import type { AttachItem, AttachTarget } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Plus, Sparkles } from "@os-playground/ui/icons";

import { attachedTo, attachTo, detachFrom, type AttachedItem, type AttachedView } from "@/lib/attachApi";
import { itemKey, parseTarget, targetKey } from "@/lib/attachKeys";
import { paths } from "@/lib/paths";

/**
 * 팀 · 프로젝트 · 배포에 붙인 앱과 독립 스킬을 보고, 붙이고, 뗀다(2026-11-06). 팀 설정 · 프로젝트 설정 · 배포 카드가 끼운다.
 *
 * ⚠ 붙이기와 떼기는 사람만 하고, 그 자리를 맡은 사람만 한다(팀은 팀원, 프로젝트는 참여한 사람, 배포는 조직 소유자). 맡지 않은 사람에게는 붙은 것만 보인다.
 * ⚠ 커넥터로 설치한 연결은 앱이다. 앱 목록의 「커넥터」 배지로 가리고, 연결마다 따로 붙인다.
 */
const kindLabel = (row: AttachedItem): string => (row.item.kind === "skill" ? "스킬" : row.connector ? "커넥터" : "앱");

const unattached = (view: AttachedView): { readonly apps: AttachedView["options"]["apps"]; readonly connectors: AttachedView["options"]["apps"]; readonly skills: AttachedView["options"]["skills"] } =>
{
    const taken = new Set(view.attached.map((row) => row.key));
    const apps = view.options.apps.filter((app) => !taken.has(itemKey({ kind: "app", appId: app.id })));

    return {
        apps: apps.filter((app) => !app.connector),
        connectors: apps.filter((app) => app.connector),
        skills: view.options.skills.filter((skill) => !taken.has(itemKey({ kind: "skill", skillId: skill.id }))),
    };
};

export function AttachedPanel({ target: given, subject }: {
    readonly target: AttachTarget;
    /** 「이 팀」 · 「이 프로젝트」 · 「이 배포」처럼 머리글에 쓸 자리의 이름 */
    readonly subject: string;
})
{
    const [view, setView] = useState<AttachedView | null | undefined>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    // ⚠ 부르는 쪽이 매번 새 객체를 넘겨도 다시 읽지 않게, 자리를 글로 가려 같은 자리면 같은 값을 쓴다
    const key = targetKey(given);
    const target = useMemo((): AttachTarget => parseTarget(key) ?? given, [key]);

    const load = useCallback((): void =>
    {
        void attachedTo(target).then(setView);
    }, [target]);

    useEffect(load, [load]);

    const change = (work: () => ReturnType<typeof attachTo>): void =>
    {
        setBusy(true);
        setProblem(null);
        void work().then((sent) =>
        {
            setBusy(false);

            if (!sent.ok)
            {
                setProblem(sent.error);
            }

            load();
        });
    };

    if (view === null)
    {
        return null;
    }

    if (view === undefined)
    {
        return <p role="alert" className="text-destructive">붙인 것을 읽지 못했어요. 새로고침해 주세요.</p>;
    }

    const choices = unattached(view);
    const empty = choices.apps.length + choices.connectors.length + choices.skills.length === 0;
    const pick = (item: AttachItem): void => change(() => attachTo(target, item));

    return (
        <section data-slot="attached-panel" aria-label={`${subject}에 붙인 앱과 스킬`} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{subject}에 붙인 앱과 스킬이에요.</p>
                <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="ml-auto" disabled={!view.canAttach || busy || empty} />}>
                        <Plus data-icon="inline-start" aria-hidden />붙이기
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        {choices.apps.length === 0
                            ? null
                            : (
                                <DropdownMenuGroup>
                                    <DropdownMenuLabel>앱</DropdownMenuLabel>
                                    {choices.apps.map((app) => <DropdownMenuItem key={app.id} onClick={() => pick({ kind: "app", appId: app.id })}>{app.name}</DropdownMenuItem>)}
                                </DropdownMenuGroup>
                            )}
                        {choices.connectors.length === 0
                            ? null
                            : (
                                <>
                                    {choices.apps.length === 0 ? null : <DropdownMenuSeparator />}
                                    <DropdownMenuGroup>
                                        <DropdownMenuLabel>커넥터</DropdownMenuLabel>
                                        {choices.connectors.map((app) => <DropdownMenuItem key={app.id} onClick={() => pick({ kind: "app", appId: app.id })}>{app.name}</DropdownMenuItem>)}
                                    </DropdownMenuGroup>
                                </>
                            )}
                        {choices.skills.length === 0
                            ? null
                            : (
                                <>
                                    {choices.apps.length + choices.connectors.length === 0 ? null : <DropdownMenuSeparator />}
                                    <DropdownMenuGroup>
                                        <DropdownMenuLabel>스킬</DropdownMenuLabel>
                                        {choices.skills.map((skill) => <DropdownMenuItem key={skill.id} onClick={() => pick({ kind: "skill", skillId: skill.id })}>{skill.name}</DropdownMenuItem>)}
                                    </DropdownMenuGroup>
                                </>
                            )}
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
            {view.canAttach ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">붙이고 떼는 일은 이 자리를 맡은 사람만 할 수 있어요.</p>}
            {problem === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{problem}</p>}
            {view.attached.length === 0
                ? (
                    <EmptyState
                        media={<Sparkles className="size-6" aria-hidden />}
                        title="붙인 것이 없어요"
                        description="설치한 앱과 만든 스킬을 골라 붙여 보세요."
                        action={<Button variant="outline" nativeButton={false} render={<Link href={paths.skills()} />}>스킬 보기</Button>}
                    />
                )
                : (
                    <ul aria-label="붙인 앱과 스킬" className="flex flex-col gap-2">
                        {view.attached.map((row) => (
                            <li key={row.key} data-item={row.key}>
                                <Card className="flex-row items-center gap-3 px-4 py-3">
                                    <div className="flex min-w-0 flex-col">
                                        <span className="flex items-center gap-2 font-medium">{row.name}<Badge variant="outline">{kindLabel(row)}</Badge></span>
                                        {row.description === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{row.description}</span>}
                                        {row.by === undefined ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{row.by} 님이 붙였어요.</span>}
                                    </div>
                                    {view.canAttach ? <Button variant="outline" size="sm" className="ml-auto" disabled={busy} aria-label={`${row.name} 떼기`} onClick={() => change(() => detachFrom(target, row.item))}>떼기</Button> : null}
                                </Card>
                            </li>
                        ))}
                    </ul>
                )}
        </section>
    );
}
