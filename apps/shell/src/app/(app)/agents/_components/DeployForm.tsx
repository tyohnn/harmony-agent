"use client";

import { use, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { toast } from "@os-playground/ui/components/toast";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Bot, Calendar, ExternalLink, MessageCircleQuestion } from "@os-playground/ui/icons";

import { validSchedule } from "@os-playground/agents";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { useUnsavedGuard } from "@/components/form/UnsavedGuard";
import { agentDetail, createDeployment, type AgentDetail } from "@/lib/agentsApi";
import { listEnvironments, type EnvironmentRow } from "@/lib/environmentsApi";
import { FormScreenPending } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { nextRunAt, wallTime } from "./labels";

/**
 * 배포 만들기. Console 의 「배포 만들기」를 따른다: 일반(이름 · 에이전트와 버전 · 환경 · 초기 메시지 · 예산), 트리거(수동 · 일정),
 * 리소스(메모리 저장소), 아래의 「닫기 · 배포 만들기」.
 *
 * ⚠ 배포는 코드 안의 인스턴스(고용)다. 만들면 홈 폴더와 메모리 저장소가 새로 선다.
 * ⚠ 환경은 보관하지 않은 것 가운데 고르고, 처음에는 조직의 기본 환경이 골라져 있다. 세션은 그 배포의 홈 폴더에 본보기 저장소를 펼쳐 일한다.
 *    자격 증명 보관소는 서면 리소스에 칸을 더한다. 쓸 수 없는 칸은 세우지 않는다.
 * ⚠ 칸의 문제는 그 칸 아래에 붉은 글로 알린다(`FieldError`). 이름은 만들기를 눌러 본 뒤부터, 예산 · 일정은 적는 대로 알린다.
 * ⚠ 바꾼 것이 있는 채로 이 화면을 떠나면 확인 창이 묻는다(`useUnsavedGuard`). 만들기가 끝나면 묻지 않고 에이전트로 간다.
 * ⚠ 일정은 서버가 깨워 돌린다(8단계). 칸을 고칠 때마다 다음 실행을 그 시간대의 벽시계로 보이고, 읽지 못하는 일정은 만들지 않는다.
 *    웹훅은 트리거를 고르지 않아도 늘 열려 있고, 주소와 비밀은 배포를 만든 뒤 배포 탭의 「웹훅」에서 받는다.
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

function Field({ label, optional, aside, hint, error, errorId, children }: { readonly label: string; readonly optional?: boolean; readonly aside?: ReactNode; readonly hint?: string; readonly error?: string | undefined; readonly errorId?: string; readonly children: ReactNode })
{
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex items-center">
                <span className="font-medium">{label}{optional === true ? <span className="ml-1 font-normal text-muted-foreground">(선택 사항)</span> : null}</span>
                <span className="ml-auto">{aside}</span>
            </div>
            {children}
            {error === undefined || errorId === undefined ? null : <FieldError id={errorId}>{error}</FieldError>}
            {hint === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{hint}</p>}
        </div>
    );
}

/** 에이전트를 읽는 동안의 배포 만들기. 경로의 에이전트 이름과 양식 자리가 막대로 선다 */
export function DeployFormPending()
{
    return <FormScreenPending crumbs={[undefined, "새 배포"]} title="배포 만들기" />;
}

const DEFAULT_CRON = "0 9 * * 1-5";
const DEFAULT_TIMEZONE = "Asia/Seoul";

export function DeployForm({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const [detail, setDetail] = useState<AgentDetail | undefined | null>(null);
    const [name, setName] = useState("");
    const [version, setVersion] = useState("latest");
    const [message, setMessage] = useState("");
    const [budget, setBudget] = useState("");
    const [trigger, setTrigger] = useState<"manual" | "schedule">("manual");
    const [cron, setCron] = useState(DEFAULT_CRON);
    const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const now = useNowOnce();
    const [environments, setEnvironments] = useState<ReadonlyArray<EnvironmentRow>>([]);
    const [environmentId, setEnvironmentId] = useState("");
    const [attempted, setAttempted] = useState(false);
    const guard = useUnsavedGuard(
        name.trim() !== "" || version !== "latest" || message.trim() !== "" || budget.trim() !== "" || trigger !== "manual" || cron !== DEFAULT_CRON || timezone !== DEFAULT_TIMEZONE
        || environmentId !== ((environments.find((row) => row.isDefault) ?? environments[0])?.id ?? ""),
    );

    useEffect(() =>
    {
        void agentDetail(id).then(setDetail);
        void listEnvironments().then((rows) =>
        {
            const usable = (rows ?? []).filter((row) => row.archivedAt === undefined);

            setEnvironments(usable);
            setEnvironmentId((current) => (current !== "" ? current : (usable.find((row) => row.isDefault) ?? usable[0])?.id ?? ""));
        });
    }, [id]);

    if (detail === null || detail === undefined)
    {
        return detail === null ? <DeployFormPending /> : <p className="p-6 text-destructive">에이전트를 읽지 못했어요.</p>;
    }

    const budgetUsd = budget.trim() === "" ? undefined : Number(budget);
    const schedule = { expression: cron.trim(), timezone: timezone.trim() };
    const scheduleOk = validSchedule(schedule);
    const next = trigger === "schedule" && scheduleOk ? nextRunAt(schedule, now) : undefined;
    const budgetOk = budgetUsd === undefined || (Number.isFinite(budgetUsd) && budgetUsd > 0);
    const nameError = attempted && name.trim() === "" ? "이름을 적어 주세요." : undefined;
    const budgetError = budgetOk ? undefined : "0보다 큰 숫자로 적어 주세요.";
    const scheduleError = trigger === "schedule" && !scheduleOk ? "cron 다섯 칸과 시간대(예: Asia/Seoul)를 확인해 주세요." : undefined;
    const valid = name.trim() !== "" && budgetOk && (trigger === "manual" || scheduleOk);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <nav aria-label="이동 경로" className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                    <Link href={paths.agent(id)} className="text-muted-foreground hover:text-foreground">{detail.agent.config.name}</Link>
                    <span className="text-muted-foreground">/</span>
                    <span>새 배포</span>
                </nav>
            </div>
            <form
                className="min-h-0 flex-1 overflow-y-auto"
                onSubmit={(event) =>
                {
                    event.preventDefault();

                    if (!valid)
                    {
                        setAttempted(true);

                        return;
                    }

                    setBusy(true);
                    setError(null);
                    void createDeployment(id, {
                        name: name.trim(),
                        ...(version === "latest" ? {} : { agentVersion: Number(version) }),
                        ...(message.trim() === "" ? {} : { initialMessage: message.trim() }),
                        ...(budgetUsd === undefined ? {} : { budgetUsd }),
                        ...(trigger === "schedule" ? { schedule: { type: "cron" as const, expression: cron.trim(), timezone: timezone.trim() } } : {}),
                        ...(environmentId === "" ? {} : { environmentId }),
                    }).then((created) =>
                    {
                        setBusy(false);

                        if (created === undefined)
                        {
                            setError("배포를 만들지 못했어요. 칸을 확인하고 다시 해 주세요.");

                            return;
                        }

                        guard.allow();
                        toast.add({ title: "배포를 만들었어요", type: "success" });
                        router.push(paths.agent(id));
                    });
                }}
            >
                <div className="mx-auto flex w-full max-w-4xl flex-col px-6 py-8">
                    <h1 className="text-[length:var(--ui-text-2xl)] font-semibold">배포 만들기</h1>

                    <Section title="일반">
                        <Field label="이름" error={nameError} errorId="deploy-name-error"><Input aria-label="배포 이름" placeholder="매일 아침 할 일 정리" value={name} onChange={(event) => setName(event.target.value)} {...invalidProps("deploy-name-error", nameError)} /></Field>
                        <Field label="에이전트" aside={<Link href={paths.agent(id)} className="flex items-center gap-1 text-[length:var(--ui-text-sm)] text-primary hover:underline">에이전트 보기<ExternalLink className="size-3" aria-hidden /></Link>}>
                            <div className="flex gap-2">
                                <span className="flex items-center gap-2 rounded-md border border-border px-3 py-1.5"><Bot className="size-4" aria-hidden />{detail.agent.config.name}</span>
                                <NativeSelect aria-label="에이전트 버전" value={version} onChange={(event) => setVersion(event.target.value)}>
                                    <NativeSelectOption value="latest">{`최신(v${detail.agent.version})`}</NativeSelectOption>
                                    {[...detail.versions].reverse().map((item) => <NativeSelectOption key={item.version} value={String(item.version)}>{`v${item.version}에 고정`}</NativeSelectOption>)}
                                </NativeSelect>
                            </div>
                        </Field>
                        <Field label="환경" aside={<Link href={paths.environments()} className="flex items-center gap-1 text-[length:var(--ui-text-sm)] text-primary hover:underline">환경 보기<ExternalLink className="size-3" aria-hidden /></Link>}>
                            <NativeSelect aria-label="환경" value={environmentId} onChange={(event) => setEnvironmentId(event.target.value)}>
                                {environments.map((environment) => <NativeSelectOption key={environment.id} value={environment.id}>{environment.name}</NativeSelectOption>)}
                            </NativeSelect>
                        </Field>
                        <Field label="초기 메시지" optional hint="「지금 실행」할 때마다 에이전트에게 보내요. 비우면 세션에서 말을 직접 적어요.">
                            <Textarea aria-label="초기 메시지" rows={3} placeholder="오늘 고칠 README의 오타를 찾아 고쳐 줘" value={message} onChange={(event) => setMessage(event.target.value)} />
                        </Field>
                        <Field label="예산" optional error={budgetError} errorId="deploy-budget-error" hint="공개 가격으로 셈한 비용이 이 금액에 닿으면 세션을 멈춰요. 한도를 두지 않으려면 비워 두세요.">
                            <Input aria-label="예산" inputMode="decimal" placeholder="US$" value={budget} onChange={(event) => setBudget(event.target.value)} {...invalidProps("deploy-budget-error", budgetError)} />
                        </Field>
                    </Section>

                    <Section title="트리거">
                        <div role="radiogroup" aria-label="트리거" className="grid grid-cols-2 rounded-md bg-muted p-1">
                            <Button type="button" role="radio" aria-checked={trigger === "manual"} variant={trigger === "manual" ? "secondary" : "ghost"} onClick={() => setTrigger("manual")}><MessageCircleQuestion data-icon="inline-start" aria-hidden />수동</Button>
                            <Button type="button" role="radio" aria-checked={trigger === "schedule"} variant={trigger === "schedule" ? "secondary" : "ghost"} onClick={() => setTrigger("schedule")}><Calendar data-icon="inline-start" aria-hidden />일정</Button>
                        </div>
                        {trigger === "manual"
                            ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">에이전트 화면의 「지금 실행」이나 배포 탭의 「웹훅」으로 실행해요.</p>
                            : (
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <Field label="cron"><Input aria-label="cron" className="font-mono" value={cron} onChange={(event) => setCron(event.target.value)} {...invalidProps("deploy-schedule-error", scheduleError)} /></Field>
                                    <Field label="시간대"><Input aria-label="시간대" value={timezone} onChange={(event) => setTimezone(event.target.value)} {...invalidProps("deploy-schedule-error", scheduleError)} /></Field>
                                    {scheduleOk
                                        ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground sm:col-span-2">{next === undefined ? "" : `다음 실행 · ${wallTime(next, schedule.timezone)}`}</p>
                                        : <div className="sm:col-span-2"><FieldError id="deploy-schedule-error">{scheduleError}</FieldError></div>}
                                </div>
                            )}
                    </Section>

                    <Section title="리소스">
                        <Field label="메모리 저장소" hint="배포마다 새 저장소를 만들어요.">
                            <NativeSelect aria-label="메모리 저장소" value="new" disabled><NativeSelectOption value="new">새로 만들기</NativeSelectOption></NativeSelect>
                        </Field>
                    </Section>

                    {error === null ? null : <p role="alert" className="pt-4 text-destructive">{error}</p>}
                    <div className="sticky bottom-0 flex justify-end gap-2 bg-background py-4">
                        <Button type="button" variant="secondary" nativeButton={false} render={<Link href={paths.agent(id)} />}>닫기</Button>
                        <Button type="submit" disabled={busy}>배포 만들기</Button>
                    </div>
                </div>
            </form>
            {guard.dialog}
        </div>
    );
}
