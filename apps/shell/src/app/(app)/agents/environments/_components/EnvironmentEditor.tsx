"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Alert, AlertDescription } from "@os-playground/ui/components/alert";
import { Button } from "@os-playground/ui/components/button";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { toast } from "@os-playground/ui/components/toast";
import { Info } from "@os-playground/ui/icons";

import { blankEnvironmentDraft, presetById, presetDraft, type EnvironmentIssue } from "@os-playground/agents";

import { useUnsavedGuard } from "@/components/form/UnsavedGuard";
import { draftOf, formOf, type EnvironmentForm } from "@/lib/environments";
import { saveEnvironment } from "@/lib/environmentsApi";
import { hasMetadataIssues, metadataRowIssues } from "@/lib/environmentsMetadata";
import { paths } from "@/lib/paths";

import { EnvironmentSections } from "./EnvironmentSections";
import { useInstalledApps } from "./useInstalledApps";

/**
 * 환경 만들기. Console 처럼 Limited 에 아무것도 허용하지 않은 채로 시작하고, 호스팅은 여기서만 고른다. 고치기는 상세 화면이 그 자리에서 한다
 * (`EnvironmentDetail`). 옛 고치기 주소(`…/[id]/edit`)는 상세로 보낸다.
 *
 * ⚠ 검사는 서버가 한다(도메인의 `environmentIssues`). 받은 고칠 곳은 칸 아래에 붉은 글로 보인다(`FieldError`). 메타데이터 줄은 겹친 열쇠가
 *    저장할 때 합쳐지므로 보내기 전에 먼저 잰다.
 * ⚠ 바꾼 것이 있는 채로 이 화면을 떠나면 확인 창이 묻는다(`useUnsavedGuard`). 만들기가 끝나면 묻지 않고 환경으로 간다.
 */
export function EnvironmentEditor({ searchParams }: { readonly searchParams?: Promise<{ preset?: string }> })
{
    const preset = searchParams === undefined ? undefined : presetById(use(searchParams).preset ?? "");
    const router = useRouter();
    const [seed] = useState<EnvironmentForm>(() => formOf((preset === undefined ? undefined : presetDraft(preset.id)) ?? blankEnvironmentDraft()));
    const [form, setForm] = useState<EnvironmentForm>(seed);
    const [baseline] = useState(() => JSON.stringify(seed));
    const apps = useInstalledApps();
    const [issues, setIssues] = useState<ReadonlyArray<EnvironmentIssue>>([]);
    const [attempted, setAttempted] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const guard = useUnsavedGuard(JSON.stringify(form) !== baseline);
    const metadataIssues = metadataRowIssues(attempted ? form.metadata : []);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <nav aria-label="이동 경로" className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                    <Link href={paths.environments()} className="text-muted-foreground hover:text-foreground">환경</Link>
                </nav>
            </div>
            <form
                className="min-h-0 flex-1 overflow-y-auto"
                onSubmit={(event) =>
                {
                    event.preventDefault();
                    setAttempted(true);
                    setError(null);

                    if (hasMetadataIssues(metadataRowIssues(form.metadata)))
                    {
                        return;
                    }

                    setBusy(true);
                    void saveEnvironment(draftOf(form)).then((saved) =>
                    {
                        setBusy(false);
                        setIssues(saved.kind === "invalid" ? saved.issues : []);

                        if (saved.kind === "failed")
                        {
                            setError(saved.error);
                        }

                        if (saved.kind === "saved")
                        {
                            guard.allow();
                            toast.add({ title: "환경을 만들었어요", type: "success" });
                            router.push(paths.environment(saved.environment.id));
                        }
                    });
                }}
            >
                <div className="mx-auto flex w-full max-w-4xl flex-col px-6 py-8">
                    <h1 className="text-[length:var(--ui-text-2xl)] font-semibold">환경 만들기</h1>

                    {preset === undefined
                        ? null
                        : (
                            <Alert className="mt-4">
                                <Info aria-hidden />
                                <AlertDescription>
                                    {`${preset.name} 프리셋을 복사했어요. 저장하면 환경 목록에 더해지고, 프리셋은 그대로예요.`}
                                    {preset.skills.length === 0 && preset.appSkillNames.length === 0 ? null : ` 에이전트에 이 스킬을 함께 붙이면 좋아요: ${[...preset.skills.map((skill) => skill.skill_id), ...preset.appSkillNames].join(" · ")}.`}
                                </AlertDescription>
                            </Alert>
                        )}

                    <EnvironmentSections form={form} issues={issues} metadataIssues={metadataIssues} apps={apps} hostingLocked={false} onChange={(patch) => setForm({ ...form, ...patch })} />

                    {error === null ? null : <p role="alert" className="pt-4 text-destructive">{error}</p>}
                    <div className="sticky bottom-0 flex justify-end gap-2 bg-background py-4">
                        <Button type="button" variant="secondary" nativeButton={false} render={<Link href={paths.environments()} />}>닫기</Button>
                        <Button type="submit" disabled={busy}>환경 만들기</Button>
                    </div>
                </div>
            </form>
            {guard.dialog}
        </div>
    );
}
