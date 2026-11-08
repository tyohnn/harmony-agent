"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Schema } from "effect";

import { Alert, AlertDescription } from "@os-playground/ui/components/alert";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { toast } from "@os-playground/ui/components/toast";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Info } from "@os-playground/ui/icons";

import { blankEnvironmentDraft, presetById, presetDraft, type EnvironmentIssue } from "@os-playground/agents";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { useUnsavedGuard } from "@/components/form/UnsavedGuard";
import { draftOf, formOf, issuesAt, type EnvironmentForm } from "@/lib/environments";
import { environmentDetail, saveEnvironment } from "@/lib/environmentsApi";
import { FormScreenPending } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

import { ComputerFields, NetworkFields, PackageFields, Section, type FormChange } from "./EnvironmentFields";

/**
 * 환경 만들기와 고치기. 같은 양식을 쓰고, 고칠 때는 지금 환경으로 채운다. 만들기는 Console 처럼 Limited 에 아무것도 허용하지 않은 채로 시작한다.
 *
 * ⚠ 검사는 서버가 한다(도메인의 `environmentIssues`). 받은 고칠 곳을 단락마다 문구로 보인다.
 * ⚠ 이름 · 설명의 문제는 그 칸 아래에, 나머지는 단락 끝에 붉은 글로 알린다(`FieldError`).
 * ⚠ 바꾼 것이 있는 채로 이 화면을 떠나면 확인 창이 묻는다(`useUnsavedGuard`). 저장이 끝나면 묻지 않고 환경으로 간다.
 * ⚠ 지금 컴퓨터(로컬 어댑터)는 네트워크 · 패키지 · 사양 · 앱 자격 증명을 지키지 않는다. 양식 맨 위 한 곳에서만 알린다(배포 카드는 알리지 않는다).
 */
const InstalledApp = Schema.Struct({ id: Schema.String, name: Schema.String });

export function EnvironmentEditor({ params, searchParams }: { readonly params?: Promise<{ id: string }>; readonly searchParams?: Promise<{ preset?: string }> })
{
    const id = params === undefined ? undefined : use(params).id;
    const preset = searchParams === undefined ? undefined : presetById(use(searchParams).preset ?? "");
    const router = useRouter();
    const [seed] = useState<EnvironmentForm | null>(() => (id === undefined ? formOf((preset === undefined ? undefined : presetDraft(preset.id)) ?? blankEnvironmentDraft()) : null));
    const [form, setForm] = useState<EnvironmentForm | null | undefined>(seed);
    // 처음 채운 양식. 이것과 다르면 저장하지 않은 변경 사항이다
    const [baseline, setBaseline] = useState<string | null>(seed === null ? null : JSON.stringify(seed));
    const [apps, setApps] = useState<ReadonlyArray<{ readonly id: string; readonly name: string }>>([]);
    const [issues, setIssues] = useState<ReadonlyArray<EnvironmentIssue>>([]);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() =>
    {
        void read(Schema.Array(InstalledApp), paths.appsApi()).then((installed) => setApps(installed ?? []));

        if (id !== undefined)
        {
            void environmentDetail(id).then((detail) =>
            {
                const loaded = detail === undefined ? undefined : formOf(detail.environment);

                setForm(loaded);
                setBaseline(loaded === undefined ? null : JSON.stringify(loaded));
            });
        }
    }, [id]);

    const guard = useUnsavedGuard(form !== null && form !== undefined && baseline !== null && JSON.stringify(form) !== baseline);

    if (form === null || form === undefined)
    {
        return form === null ? <FormScreenPending crumbs={["환경"]} title={id === undefined ? "환경 만들기" : "환경 고치기"} /> : <p className="p-6 text-destructive">환경을 읽지 못했어요. 다시 열어 주세요.</p>;
    }

    const change: FormChange = (patch) => setForm({ ...form, ...patch });
    const back = id === undefined ? paths.environments() : paths.environment(id);
    const title = id === undefined ? "환경 만들기" : "환경 고치기";
    const nameIssues = issuesAt(issues, "name");
    const descriptionIssues = issuesAt(issues, "description");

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
                    setBusy(true);
                    setError(null);
                    void saveEnvironment(draftOf(form), id).then((saved) =>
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
                            toast.add({ title: id === undefined ? "환경을 만들었어요" : "환경을 저장했어요", type: "success" });
                            router.push(paths.environment(saved.environment.id));
                        }
                    });
                }}
            >
                <div className="mx-auto flex w-full max-w-4xl flex-col px-6 py-8">
                    <h1 className="text-[length:var(--ui-text-2xl)] font-semibold">{title}</h1>
                    <Alert className="mt-4">
                        <Info aria-hidden />
                        <AlertDescription>적은 설정은 아직 기록만 하고 지키지 않아요.</AlertDescription>
                    </Alert>

                    {preset === undefined || id !== undefined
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

                    <Section title="일반">
                        <label className="flex flex-col gap-1.5">
                            <span className="font-medium">이름</span>
                            <Input aria-label="환경 이름" placeholder="예: 파이썬 분석" value={form.name} onChange={(event) => change({ name: event.target.value })} {...invalidProps("environment-name-error", nameIssues[0])} />
                            {nameIssues.map((issue) => <FieldError key={issue} id="environment-name-error">{issue}</FieldError>)}
                        </label>
                        <label className="flex flex-col gap-1.5">
                            <span className="font-medium">설명<span className="ml-1 font-normal text-muted-foreground">(선택)</span></span>
                            <Textarea aria-label="설명" rows={2} value={form.description} onChange={(event) => change({ description: event.target.value })} {...invalidProps("environment-description-error", descriptionIssues[0])} />
                            {descriptionIssues.map((issue) => <FieldError key={issue} id="environment-description-error">{issue}</FieldError>)}
                        </label>
                    </Section>

                    <Section title="네트워크" source="Managed Agents" description="컴퓨터가 요청을 보낼 수 있는 곳이에요." issues={issuesAt(issues, "config.networking")}>
                        <NetworkFields form={form} onChange={change} />
                    </Section>

                    <Section title="패키지" source="Managed Agents" description="컴퓨터를 띄울 때 미리 설치해요. 여럿이면 쉼표로 나눠요." issues={issuesAt(issues, "config.packages")}>
                        <PackageFields form={form} onChange={change} />
                    </Section>

                    <Section title="컴퓨터" source="OS Playground" issues={issuesAt(issues, "computer")}>
                        <ComputerFields form={form} apps={apps} onChange={change} />
                    </Section>

                    {error === null ? null : <p role="alert" className="pt-4 text-destructive">{error}</p>}
                    <div className="sticky bottom-0 flex justify-end gap-2 bg-background py-4">
                        <Button type="button" variant="secondary" nativeButton={false} render={<Link href={back} />}>닫기</Button>
                        <Button type="submit" disabled={busy}>{id === undefined ? "환경 만들기" : "저장하기"}</Button>
                    </div>
                </div>
            </form>
            {guard.dialog}
        </div>
    );
}
