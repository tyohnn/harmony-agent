"use client";

import { use, useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { toast } from "@os-playground/ui/components/toast";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Badge } from "@os-playground/ui/components/badge";
import { Calendar, ExternalLink, MessageCircleQuestion } from "@os-playground/ui/icons";

import { validSchedule } from "@os-playground/agents";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { useUnsavedGuard } from "@/components/form/UnsavedGuard";
import { AgentPicker } from "@/components/agents/AgentPicker";
import { agentDetail, createDeployment, listAgents, type AgentDetail, type AgentRow } from "@/lib/agentsApi";
import { deployChoices } from "@/lib/deployChoice";
import { EnvironmentPicker } from "@/components/environments/EnvironmentPicker";
import { FormScreenPending } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { SchedulePicker } from "./SchedulePicker";
import { cronOf, DEFAULT_PICKER } from "./scheduleCron";

/**
 * 배포 만들기. Console 의 「배포 만들기」를 따른다: 일반(이름 · 에이전트와 버전 · 환경 · 초기 메시지 · 예산), 트리거(수동 · 일정),
 * 리소스(메모리 저장소), 아래의 「닫기 · 배포 만들기」.
 *
 * ⚠ 배포는 코드 안의 인스턴스(고용)다. 만들면 홈 폴더와 메모리 저장소가 새로 선다.
 * ⚠ 환경은 보관하지 않은 것 가운데 고르개(`EnvironmentPicker`)로 고르고, 처음에는 조직의 기본 환경이 골라져 있다. 고르개의 「편집」 · 「새 환경 추가」가
 *    환경 대화 상자를 연다(2026-11-11, 환경을 모아 보는 표는 두지 않는다). 세션은 그 배포의 홈 폴더에 본보기 저장소를 펼쳐 일한다.
 *    자격 증명 보관소는 서면 리소스에 칸을 더한다. 쓸 수 없는 칸은 세우지 않는다.
 * ⚠ 칸의 문제는 그 칸 아래에 붉은 글로 알린다(`FieldError`). 이름은 만들기를 눌러 본 뒤부터, 예산 · 일정은 적는 대로 알린다.
 * ⚠ 바꾼 것이 있는 채로 이 화면을 떠나면 확인 창이 묻는다(`useUnsavedGuard`). 만들기가 끝나면 묻지 않고 에이전트로 간다.
 * ⚠ 일정은 서버가 깨워 돌린다(8단계). 고르개(`SchedulePicker`)가 빈도 · 시각 · 시간대에서 cron 식을 만들고 다음 5회를 그 시간대의 벽시계로 보이며,
 *    읽지 못하는 일정은 만들지 않는다.
 * ⚠ 버전은 만들 때 고른 번호로 고정한다(「바꾸기 전까지 이 버전으로 돌아요」). 고르지 않으면 지금의 최신 버전이다.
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

const DEFAULT_CRON = cronOf(DEFAULT_PICKER);
const DEFAULT_TIMEZONE = "Asia/Seoul";

export function DeployForm({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id: routeId } = use(params);
    // 고른 에이전트. 처음에는 주소의 에이전트이고, 고르개로 바꾸면 주소도 함께 바꾼다(양식에 적은 것은 그대로 둔다)
    const [id, setId] = useState(routeId);
    const [agents, setAgents] = useState<ReadonlyArray<AgentRow> | null>(null);
    const router = useRouter();
    const [detail, setDetail] = useState<AgentDetail | undefined | null>(null);
    const [name, setName] = useState("");
    // 비어 있으면 지금의 최신 버전이다
    const [version, setVersion] = useState("");
    const [message, setMessage] = useState("");
    const [budget, setBudget] = useState("");
    const [trigger, setTrigger] = useState<"manual" | "schedule">("manual");
    const [picker, setPicker] = useState(DEFAULT_PICKER);
    const [timezone, setTimezone] = useState(DEFAULT_TIMEZONE);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const now = useNowOnce();
    const [environmentId, setEnvironmentId] = useState("");
    // 고르개가 처음 골라 둔 환경(기본 환경). 이것과 다르면 바꾼 것이다
    const [firstEnvironment, setFirstEnvironment] = useState("");
    const [attempted, setAttempted] = useState(false);
    const guard = useUnsavedGuard(
        name.trim() !== "" || version !== "" || message.trim() !== "" || budget.trim() !== "" || trigger !== "manual" || cronOf(picker) !== DEFAULT_CRON || timezone !== DEFAULT_TIMEZONE
        || environmentId !== firstEnvironment,
    );

    useEffect(() =>
    {
        void agentDetail(id).then(setDetail);
    }, [id]);

    useEffect(() =>
    {
        void listAgents().then(setAgents);
    }, []);

    const chooseAgent = (value: string): void =>
    {
        const next = value.startsWith("agent:") ? value.slice("agent:".length) : "";

        if (next === "" || next === id)
        {
            return;
        }

        setId(next);
        // 버전은 에이전트마다 다르다. 새 에이전트의 최신 버전으로 돌아간다
        setVersion("");
        window.history.replaceState(null, "", paths.deploy(next));
    };

    const chooseEnvironment = useCallback((next: string): void =>
    {
        setFirstEnvironment((first) => (first === "" ? next : first));
        setEnvironmentId(next);
    }, []);

    if (detail === null || detail === undefined)
    {
        return detail === null ? <DeployFormPending /> : <p className="p-6 text-destructive">에이전트를 읽지 못했어요.</p>;
    }

    const budgetUsd = budget.trim() === "" ? undefined : Number(budget);
    const cron = cronOf(picker);
    const scheduleOk = validSchedule({ expression: cron.trim(), timezone: timezone.trim() });
    const latest = detail.agent.version;
    const chosenVersion = version === "" ? latest : Number(version);
    const budgetOk = budgetUsd === undefined || (Number.isFinite(budgetUsd) && budgetUsd > 0);
    const nameError = attempted && name.trim() === "" ? "이름을 적어 주세요." : undefined;
    const budgetError = budgetOk ? undefined : "0보다 큰 숫자로 적어 주세요.";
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
                        agentVersion: chosenVersion,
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
                            <AgentPicker
                                label="에이전트"
                                disabled={agents === null}
                                value={`agent:${id}`}
                                onValueChange={chooseAgent}
                                choices={deployChoices([...(agents ?? []).map((agent) => ({ id: agent.id, name: agent.config.name, ...(agent.archived === undefined ? {} : { archived: agent.archived }) })), ...(agents?.some((agent) => agent.id === id) === true ? [] : [{ id, name: detail.agent.config.name }])], [])}
                            />
                        </Field>
                        <Field label="버전" hint="바꾸기 전까지 이 버전으로 돌아요.">
                            <div className="flex items-center gap-2">
                                <NativeSelect aria-label="에이전트 버전" value={String(chosenVersion)} onChange={(event) => setVersion(event.target.value)}>
                                    {[...detail.versions].sort((left, right) => right.version - left.version).map((item) => <NativeSelectOption key={item.version} value={String(item.version)}>{item.version === latest ? `v${item.version} (최신)` : `v${item.version}`}</NativeSelectOption>)}
                                </NativeSelect>
                                {chosenVersion === latest ? <Badge variant="outline">최신</Badge> : null}
                            </div>
                        </Field>
                        <Field label="환경" hint="에이전트가 도는 컴퓨터의 설정이에요.">
                            <EnvironmentPicker value={environmentId} onValueChange={chooseEnvironment} onArchived={(archived) => (archived.id === environmentId ? setEnvironmentId("") : undefined)} />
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
                            : <SchedulePicker value={picker} timezone={timezone} now={now} onChange={setPicker} onTimezone={setTimezone} />}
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
