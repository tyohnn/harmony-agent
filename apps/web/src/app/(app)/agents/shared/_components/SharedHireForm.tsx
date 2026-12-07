"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { Textarea } from "@os-playground/ui/components/textarea";
import { toast } from "@os-playground/ui/components/toast";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { useUnsavedGuard } from "@/components/form/UnsavedGuard";
import { EnvironmentPicker } from "@/components/environments/EnvironmentPicker";
import { FormCrumbs, FormScreenPending } from "@/components/screen/ScreenFrame";
import { missingApps, missingAppsNote } from "@/lib/agentShare";
import { definitionSummary } from "@/lib/definitionSummary";
import type { HireTarget } from "@/lib/hireTarget";
import { initialEnvironment } from "@/lib/environmentPicker";
import type { EnvironmentRow } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";

import { hireSharedAction } from "../../../_lib/agentListingActions";
import { hireMarketAction } from "../../../_lib/agentMarketActions";

/**
 * 조직에 공유된 에이전트 · 마켓플레이스의 에이전트 고용하기(`/agents/shared/[id]` · `/agents/market/[id]`, 2026-11-23). 에이전트 고용하기와 같은 칸(이름 · 환경 · 초기 메시지 · 예산)이고 버전은 고르지 않는다.
 * 늘 공유 중인 마지막 버전으로 고용하고, 공유한 사람이 새 버전을 공유하면 고용한 에이전트에 「새 버전」이 서서 내가 업데이트한다.
 *
 * ⚠ 「이 에이전트가 쓰는 앱」은 공유한 버전의 앱 칸이고, 내가 추가하지 않은 앱은 대화에 실리지 않아 「내게 없는 앱」으로 따로 보이고 앱 화면으로 가는 링크를 둔다.
 * ⚠ 구성은 보기만 한다. 고치는 것은 공유한 사람이 원본에서 한다. 사본을 만들지 않으므로 「내 에이전트」에는 서지 않는다.
 */
function Section({ title, description, children }: { readonly title: string; readonly description?: string; readonly children: ReactNode })
{
    return (
        <section aria-label={title} className="grid gap-6 border-b border-border py-8 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="flex flex-col gap-1">
                <h2 className="font-medium">{title}</h2>
                {description === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{description}</p>}
            </div>
            <div className="flex min-w-0 flex-col gap-5">{children}</div>
        </section>
    );
}

function Field({ label, optional, hint, children }: { readonly label: string; readonly optional?: boolean; readonly hint?: string; readonly children: ReactNode })
{
    return (
        <div className="flex flex-col gap-1.5">
            <span className="font-medium">{label}{optional === true ? <span className="ml-1 font-normal text-muted-foreground">(선택)</span> : null}</span>
            {children}
            {hint === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{hint}</p>}
        </div>
    );
}

export function SharedHireFormPending()
{
    return <FormScreenPending crumbs={[undefined, "고용하기"]} title="에이전트 고용하기" />;
}

export function SharedHireForm({ shared, kind, environments }: {
    /** 주소의 게시본. 서버가 읽어 넘긴다. 없거나 거둔 것이면 `undefined` 다 */
    readonly shared: HireTarget | undefined;
    /** 없을 때의 글을 고른다 */
    readonly kind: HireTarget["kind"];
    readonly environments: ReadonlyArray<EnvironmentRow>;
})
{
    const router = useRouter();
    const [name, setName] = useState(shared?.name ?? "");
    const [message, setMessage] = useState("");
    const [budget, setBudget] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, startTransition] = useTransition();
    const [firstEnvironment] = useState(() => initialEnvironment(environments, "") ?? "");
    const [environmentId, setEnvironmentId] = useState(firstEnvironment);
    const [attempted, setAttempted] = useState(false);
    const guard = useUnsavedGuard(message.trim() !== "" || budget.trim() !== "" || environmentId !== firstEnvironment);

    if (shared === undefined)
    {
        return <EmptyState className="h-full" title={kind === "market" ? "마켓플레이스에서 찾을 수 없는 에이전트예요" : "공유된 에이전트를 찾을 수 없어요"} action={<Button nativeButton={false} render={<Link href={paths.agents()} />}>에이전트 보기</Button>} />;
    }

    const { config, apps } = shared;
    const missing = missingApps(apps);
    const budgetUsd = budget.trim() === "" ? undefined : Number(budget);
    const budgetOk = budgetUsd === undefined || (Number.isFinite(budgetUsd) && budgetUsd > 0);
    const nameError = attempted && name.trim() === "" ? "이름을 적어 주세요." : undefined;
    const budgetError = budgetOk ? undefined : "0보다 큰 숫자로 적어 주세요.";

    const submit = (): void =>
    {
        if (name.trim() === "" || !budgetOk)
        {
            setAttempted(true);

            return;
        }

        setError(null);
        startTransition(async () =>
        {
            const draft = {
                name: name.trim(),
                ...(message.trim() === "" ? {} : { initialMessage: message.trim() }),
                ...(budgetUsd === undefined ? {} : { budgetUsd }),
                ...(environmentId === "" ? {} : { environmentId }),
            };
            const created = shared.kind === "market" ? await hireMarketAction(shared.id, draft) : await hireSharedAction(shared.id, draft);

            if (!created.ok)
            {
                setError(created.error);

                return;
            }

            guard.allow();
            toast.add({ title: "에이전트를 고용했어요", type: "success" });
            router.push(paths.deployment(created.value.id));
        });
    };

    return (
        <div className="flex h-full min-h-0 flex-col">
            <form className="min-h-0 flex-1 overflow-y-auto" onSubmit={(event) => { event.preventDefault(); submit(); }}>
                <div className="mx-auto flex w-full max-w-4xl flex-col px-6 py-8">
                    <div className="mb-3"><FormCrumbs crumbs={[{ label: "에이전트", href: paths.agents() }, shared.name, "고용하기"]} /></div>
                    <h1 className="flex items-center gap-2 text-[length:var(--ui-text-2xl)] font-semibold">{shared.name}{shared.version === undefined ? null : <Badge variant="outline">v{shared.version}</Badge>}{shared.tags.map((tag) => <Badge key={tag} variant="secondary">{tag}</Badge>)}</h1>
                    {shared.description === undefined ? null : <p className="pt-1 text-muted-foreground">{shared.description}</p>}

                    <Section title="일반">
                        <Field label="이름">
                            <Input aria-label="고용한 에이전트 이름" value={name} onChange={(event) => setName(event.target.value)} {...invalidProps("shared-name-error", nameError)} />
                            {nameError === undefined ? null : <FieldError id="shared-name-error">{nameError}</FieldError>}
                        </Field>
                        <Field label="환경">
                            <EnvironmentPicker environments={environments} value={environmentId} onValueChange={setEnvironmentId} onArchived={(archived) => (archived.id === environmentId ? setEnvironmentId("") : undefined)} />
                        </Field>
                        <Field label="초기 메시지" optional hint="실행할 때마다 보내요. 비우면 실행한 뒤 직접 적어요.">
                            <Textarea aria-label="초기 메시지" rows={3} value={message} onChange={(event) => setMessage(event.target.value)} />
                        </Field>
                        <Field label="예산" optional hint="이 금액에 닿으면 세션을 멈춰요. 한도가 없으면 비워 두세요.">
                            <Input aria-label="예산" inputMode="decimal" placeholder="US$" value={budget} onChange={(event) => setBudget(event.target.value)} {...invalidProps("shared-budget-error", budgetError)} />
                            {budgetError === undefined ? null : <FieldError id="shared-budget-error">{budgetError}</FieldError>}
                        </Field>
                    </Section>

                    <Section title="이 에이전트가 쓰는 앱">
                        {apps.length === 0
                            ? <p className="text-muted-foreground">{config.apps === undefined ? "내가 추가한 앱을 모두 써요." : "앱을 쓰지 않아요."}</p>
                            : (
                                <ul aria-label="이 에이전트가 쓰는 앱" className="flex flex-wrap gap-2">
                                    {apps.map((app) => <li key={app.id}><Badge variant={app.added ? "outline" : "secondary"}>{app.name}{app.added ? "" : " · 추가 안 함"}</Badge></li>)}
                                </ul>
                            )}
                        {missing.length === 0
                            ? null
                            : (
                                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                                    {missingAppsNote(missing)}{" "}
                                    <Link href={paths.store()} className="text-primary underline-offset-4 hover:underline">앱 추가하기</Link>
                                </p>
                            )}
                    </Section>

                    <Section title="구성">
                        <Field label="모델"><span className="text-muted-foreground">{config.model.id}</span></Field>
                        {config.system === undefined || config.system.trim() === ""
                            ? null
                            : <Field label="지침"><p className="whitespace-pre-wrap rounded-md bg-muted/40 p-3">{config.system}</p></Field>}
                        {(config.rules ?? []).length === 0
                            ? null
                            : <Field label="규칙"><ul className="list-disc pl-5 text-muted-foreground">{(config.rules ?? []).map((rule) => <li key={rule}>{rule}</li>)}</ul></Field>}
                        {/* ⚠ 도구 · 트리거 · 멀티에이전트도 고용하기 전에 보인다(2026-11-23 보안 리뷰). 트리거는 내 프로젝트에 꺼진 채 복사된다 */}
                        {definitionSummary(config).map((row, index) => <Field key={`${row.label}-${index}`} label={row.label}><span className="text-muted-foreground">{row.value}</span></Field>)}
                        {(config.triggers ?? []).length === 0 ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">트리거는 프로젝트에 더할 때 꺼진 채 들어가요. 프로젝트 설정에서 보고 켜세요.</p>}
                    </Section>

                    {error === null ? null : <p role="alert" className="pt-4 text-destructive">{error}</p>}
                    <div className="sticky bottom-0 flex justify-end gap-2 bg-background py-4">
                        <Button type="button" variant="secondary" nativeButton={false} render={<Link href={paths.agents()} />}>닫기</Button>
                        <Button type="submit" disabled={busy || !shared.hireable}>고용하기</Button>
                    </div>
                </div>
            </form>
            {guard.dialog}
        </div>
    );
}
