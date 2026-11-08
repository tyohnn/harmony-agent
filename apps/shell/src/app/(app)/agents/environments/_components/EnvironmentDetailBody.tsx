"use client";

import { useState } from "react";
import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { toast } from "@os-playground/ui/components/toast";

import type { EnvironmentIssue } from "@os-playground/agents";

import { useUnsavedGuard } from "@/components/form/UnsavedGuard";
import { draftOf, formOf, type EnvironmentForm } from "@/lib/environments";
import { saveEnvironment, type EnvironmentDetail as Detail, type EnvironmentRow } from "@/lib/environmentsApi";
import { hasMetadataIssues, metadataRowIssues } from "@/lib/environmentsMetadata";
import { paths } from "@/lib/paths";

import { EnvironmentSections } from "./EnvironmentSections";
import { Section } from "./EnvironmentFields";
import { useInstalledApps } from "./useInstalledApps";

/**
 * 환경 상세의 본문. 만들기 양식과 같은 단락을 그 자리에서 고친다(Console 의 상세: 칸을 고치면 아래에 「저장하지 않은 변경 사항 · 되돌리기 · 저장」 띠가 뜬다).
 *
 * ⚠ 보관한 환경은 읽기만 한다. 양식 전체가 꺼지고 띠가 서지 않는다. 호스팅은 늘 글로만 보인다.
 * ⚠ 저장이 끝나면 부른 쪽이 새 환경을 내려 준다(`onSaved`). 부른 쪽이 이 본문을 `updatedAt` 으로 키를 달아 두어, 새 값이 처음 채운 양식이 된다.
 * ⚠ 바꾼 것이 있는 채로 이 화면을 떠나면 확인 창이 묻는다(`useUnsavedGuard`).
 */
export function rawOf(environment: EnvironmentRow): Record<string, unknown>
{
    return {
        name: environment.name,
        ...(environment.description === undefined ? {} : { description: environment.description }),
        hosting: environment.hosting,
        config: environment.config,
        computer: environment.computer,
        ...(Object.keys(environment.metadata).length === 0 ? {} : { metadata: environment.metadata }),
    };
}

export function EnvironmentDetailBody({ detail, onSaved }: { readonly detail: Detail; readonly onSaved: (environment: EnvironmentRow) => void })
{
    const { environment, deployments } = detail;
    const archived = environment.archivedAt !== undefined;
    const [saved] = useState<EnvironmentForm>(() => formOf(environment));
    const [form, setForm] = useState<EnvironmentForm>(saved);
    const [issues, setIssues] = useState<ReadonlyArray<EnvironmentIssue>>([]);
    const [attempted, setAttempted] = useState(false);
    const [busy, setBusy] = useState(false);
    const apps = useInstalledApps();

    const dirty = !archived && JSON.stringify(form) !== JSON.stringify(saved);
    const guard = useUnsavedGuard(dirty);
    const metadataIssues = metadataRowIssues(attempted ? form.metadata : []);

    const discard = (): void =>
    {
        setForm(saved);
        setIssues([]);
        setAttempted(false);
    };

    const save = (): void =>
    {
        setAttempted(true);

        if (hasMetadataIssues(metadataRowIssues(form.metadata)))
        {
            toast.add({ title: "고칠 곳이 있어요", type: "error" });

            return;
        }

        setBusy(true);
        void saveEnvironment(draftOf(form), environment.id).then((result) =>
        {
            setBusy(false);
            setIssues(result.kind === "invalid" ? result.issues : []);

            if (result.kind === "saved")
            {
                toast.add({ title: "환경을 저장했어요", type: "success" });
                onSaved(result.environment);
            }
            else
            {
                toast.add({ title: result.kind === "invalid" ? "고칠 곳이 있어요" : "저장하지 못했어요", ...(result.kind === "failed" ? { description: result.error } : {}), type: "error" });
            }
        });
    };

    return (
        <>
            <fieldset disabled={archived || busy} className="min-w-0 border-0 p-0">
                <EnvironmentSections form={form} issues={issues} metadataIssues={metadataIssues} apps={apps} hostingLocked secretsLocked={!detail.secretsEditable} onChange={(patch) => setForm({ ...form, ...patch })} />
            </fieldset>

            <Section title="원본">
                <pre className="overflow-x-auto rounded-md bg-muted/50 p-3 font-mono text-[length:var(--ui-text-xs)]">{JSON.stringify(rawOf(environment), null, 2)}</pre>
            </Section>

            <Section title="이 환경을 쓰는 배포">
                {deployments.length === 0
                    ? <span className="text-muted-foreground">아직 없어요.</span>
                    : (
                        <ul aria-label="이 환경을 쓰는 배포" className="flex flex-col gap-1">
                            {deployments.map((deployment) => (
                                <li key={deployment.id} className="flex items-center gap-2">
                                    <Link href={paths.agent(deployment.agentId)} className="hover:underline">{deployment.name}</Link>
                                    {deployment.status === "archived" ? <Badge variant="outline">보관됨</Badge> : deployment.status === "paused" ? <Badge variant="outline">일시 중지됨</Badge> : null}
                                </li>
                            ))}
                        </ul>
                    )}
            </Section>

            {dirty
                ? (
                    <div data-slot="save-bar" role="region" aria-label="저장하지 않은 변경 사항" className="sticky bottom-4 z-10 mx-auto my-4 flex w-fit items-center gap-3 rounded-lg border border-border bg-card px-4 py-2.5 shadow-sm">
                        <span className="text-[length:var(--ui-text-sm)]">저장하지 않은 변경 사항</span>
                        <Button type="button" variant="ghost" disabled={busy} onClick={discard}>되돌리기</Button>
                        <Button type="button" disabled={busy} onClick={save}>저장</Button>
                    </div>
                )
                : null}
            {guard.dialog}
        </>
    );
}
