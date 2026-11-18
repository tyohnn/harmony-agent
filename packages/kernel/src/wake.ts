import { randomUUID } from "node:crypto";

import { appWakeEvent } from "@os-playground/apps";
import type { TurnOptions } from "@os-playground/session";
import { acceptsTrigger, announcesRun, archiveVerdict, dueAt, hookMessage, outboundEvent, pausesOn, runEventType, statusAfter, statusEventType, type DeploymentEventType, type DeploymentRun, type ChannelScope, type DeploymentStatus, type HookTarget, type Instance, type PausedReason, type RunError, type RunOutcome, type RunSource, type RunTrigger, type StatusAction } from "@os-playground/agents";
import { Option, Schema } from "effect";

import { rosterOf, visibleChannel } from "./access";
import { detachAppEvents } from "./app-events";
import { stopComputer } from "./computers";
import { isManagedDeployment } from "./managed";
import { controlsDeployment } from "./project-control";
import type { Upload } from "./attachments";
import { type KernelConfig } from "./config";
import { newHookSecret, verifyHook, type HookHeaders, type HookVerdict } from "./hooks";
import { publish } from "./outbound";
import { sendMessage, startInstanceSession, type OutgoingMessage, type StartedSession } from "./turns";

/**
 * 실행하기(8단계). 사람이 호출하지 않아도 배포가 세션을 연다. 일정(cron)과 들어오는 웹훅 둘이 실행하고, 「지금 실행」도 같은 길을 지난다.
 * 9단계부터는 앱이 청한 재실행도 시계(`tick`)가 웹훅의 길로 실행한다.
 *
 * ⚠ **실행할 때마다 실행 한 줄을 먼저 잡는다.** DB 가 같은 배포의 같은 예약 시각 · 같은 웹훅 이벤트 번호를 한 번만 받으므로, 실행하는
 *    쪽이 둘이어도(다시 뜬 개발 서버 · 두 번 온 웹훅) 세션은 하나만 선다. 잡은 뒤 세션을 열거나 잇고, 그 결과로 실행을 끝낸다.
 * ⚠ **실행은 세션을 열었는지로 끝난다**(Managed Agents 의 `deployment_run`). 세션이 끝났는지는 그 세션의 이벤트가 말한다.
 * ⚠ 일정과 웹훅이 실행한 실행은 `deployment_run.*` 이벤트를 밖으로 알리고(`outbound.ts`), 「지금 실행」은 알리지 않는다.
 *    상태를 바꾸면 `deployment.paused` · `unpaused` · `archived` 를 알린다.
 * ⚠ 시계는 넣어 준다(`now`). 테스트가 9시를 흉내 낼 수 있게 하려는 것이다.
 * ⚠ 서버 안에서 30초마다 실행하는 것은 로컬 개발용이다(`startScheduler`). 배포한 서버는 함수가 잠들기 때문에 Vercel Cron 이나
 *    Workflow 가 같은 `tick` 을 호출하게 한다.
 */
const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const GRACE_MS = 90_000;
const INTERVAL_MS = 30_000;

const MISSING_MESSAGE: RunError = { type: "initial_message_missing_error", message: "초기 메시지가 없어 세션을 열지 못했어요. 배포에 초기 메시지를 적어 주세요." };
const MISSING_AGENT: RunError = { type: "agent_missing_error", message: "배포의 에이전트를 찾지 못해 세션을 열지 못했어요." };

const announce = (type: DeploymentEventType, subject: string, config: KernelConfig, now: Date): void =>
    publish(outboundEvent({ id: `whe_${randomUUID().replace(/-/g, "")}`, type, subject, tenantId: config.tenantId, now }));

const ARCHIVED_AGENT: RunError = { type: "agent_archived_error", message: "배포의 에이전트를 보관해서 세션을 열지 못했어요. 다른 에이전트로 배포를 만들어 주세요." };

const opened = (started: StartedSession | undefined): RunOutcome => (started === undefined ? { error: MISSING_AGENT } : { sessionId: started.id });

/**
 * 배포의 초기 메시지로 새 세션을 연다. 배포의 실행이라 연 사람을 적지 않는다(청중은 조직). 「지금 실행」이면 누른 사람이 첫 메시지의 보낸 이로 남는다.
 */
const openWith = async (deployment: Instance, message: OutgoingMessage, config: KernelConfig): Promise<RunOutcome> =>
{
    // ⚠ 보관한 에이전트의 배포는 세션을 열지 않는다. 없는 에이전트(`agent_missing_error`)와 갈라 둬야 화면이 이유를 바로 말한다
    if ((await config.store.getAgent(config.tenantId, deployment.agentId))?.archived === true)
    {
        return { error: ARCHIVED_AGENT };
    }

    return opened(await startInstanceSession(deployment.id, message, config, { run: true }));
};

/** 그 배포가 코디네이터를 맡은 채널 하나. 보관을 막을 때 화면이 이름으로 알린다 */
export interface CoordinatedChannel
{
    readonly scope: ChannelScope;
    readonly name: string;
}

export type StatusResult =
    | Instance
    | "archived"
    /** 팀 코디네이터거나 프로젝트의 코디네이터라 보관하지 않았다. 먼저 다른 에이전트로 코디네이터를 바꿔야 한다 */
    /**
     * ⚠ `channels` 는 호출하는 쪽이 볼 수 있는 채널만이고, 볼 수 없는 채널은 `hidden` 에 수로만 센다(보안 리뷰 2026-11-06). 보관을 막는 판정은 조직의
     *    모든 채널로 하지만, 거절의 답으로 비공개 채널의 이름 · 번호가 새면 안 된다.
     */
    | { readonly kind: "coordinating"; readonly channels: ReadonlyArray<CoordinatedChannel>; readonly hidden: number }
    /** 운영이 관리하는 배포(하모니)라 조직이 바꾸지 못한다 */
    | "managed"
    /** 다른 사람이 만든 프로젝트의 코디네이터라 보기만 한다(`controlsDeployment`, 2026-11-18) */
    | "view-only"
    | undefined;

/** 그 배포가 맡은 채널. 보관해도 되면 빈 목록이다(도메인의 `archiveVerdict`) */
const coordinating = async (id: string, config: KernelConfig): Promise<ReadonlyArray<CoordinatedChannel>> =>
{
    const [teams, projects] = await Promise.all([config.store.listTeams(config.tenantId), config.store.listProjects(config.tenantId)]);
    const verdict = archiveVerdict(id, teams, projects);

    return verdict.kind === "allowed" ? [] : verdict.channels.map((scope) => ({
        scope,
        name: (scope.kind === "team" ? teams.find((team) => team.id === scope.teamId)?.name : projects.find((project) => project.id === scope.projectId)?.name) ?? "",
    }));
};

/**
 * 상태를 바꾼다(일시 중지 · 다시 시작 · 보관). 없는 배포는 `undefined`, 보관한 배포는 바꾸지 않고 `archived` 다.
 *
 * ⚠ 팀 코디네이터나 프로젝트의 코디네이터인 배포는 보관하지 않고 맡은 채널을 돌려준다(`coordinating`, 2026-11-06). 맡은 이가 사라진 채널은
 *    멘션 없는 말과 스레드 끝을 받지 못하기 때문이다. 일시 중지는 일정과 웹훅만 막으므로 막지 않는다.
 */
export const setDeploymentStatus = async (id: string, action: StatusAction, config: KernelConfig, now: Date = new Date(), reason?: PausedReason): Promise<StatusResult> =>
{
    const deployment = await config.store.getInstance(config.tenantId, id);

    if (deployment === undefined)
    {
        return undefined;
    }

    if (await isManagedDeployment(id, config))
    {
        return "managed";
    }

    if (!await controlsDeployment(id, config))
    {
        return "view-only";
    }

    const change = statusAfter(deployment.status, action, reason);

    if (change === undefined)
    {
        return "archived";
    }

    const channels = change.status === "archived" ? await coordinating(id, config) : [];

    if (channels.length > 0)
    {
        const roster = config.principal.kind === "system" ? undefined : await rosterOf(config);
        const seen = await Promise.all(channels.map((channel) => roster === undefined || visibleChannel(channel.scope, config, roster)));
        const visible = channels.filter((_, index) => seen[index] === true);

        return { kind: "coordinating", channels: visible, hidden: channels.length - visible.length };
    }

    const updated = await config.store.updateInstance(config.tenantId, id, change, now.toISOString());

    if (updated !== undefined && updated !== "archived")
    {
        announce(statusEventType(action), id, config, now);
    }

    // ⚠ 보관한 배포는 다시 깨어나지 않으므로 그 배포를 실행하던 앱 이벤트 구독을 앱에 끊는다고 알리고 삭제하고, 앱에 등록한 에이전트 계정을 거두고(RFC 7592),
    //    그 배포의 컴퓨터를 멈춘다
    if (updated !== undefined && updated !== "archived" && updated.status === "archived")
    {
        await detachAppEvents({ deploymentId: id }, config);
        await stopComputer(id, config, now);
    }

    return updated;
};

/** 웹훅이 오면 새 세션을 열지, 마지막 세션에 이어 말할지 바꾼다 */
export const setHookTarget = async (id: string, hookTarget: HookTarget, config: KernelConfig, now: Date = new Date()): Promise<Instance | "archived" | "managed" | "view-only" | undefined> =>
    (await isManagedDeployment(id, config)) ? "managed" : !await controlsDeployment(id, config) ? "view-only" : config.store.updateInstance(config.tenantId, id, { hookTarget }, now.toISOString());

/**
 * 실행 하나. 실행을 잡고, `start` 로 세션을 열거나 이은 뒤 그 결과로 끝낸다. 이미 잡힌 실행이면 `undefined` 다.
 * 일정이 실행했는데 고쳐야만 다시 실행될 수 있는 실패면 그 오류를 이유로 배포를 멈춘다.
 */
const runOnce = async (deployment: Instance, trigger: RunTrigger, keys: Pick<DeploymentRun, "scheduledAt" | "eventId" | "source">, start: () => Promise<RunOutcome>, config: KernelConfig, now: Date): Promise<DeploymentRun | undefined> =>
{
    const run = await config.store.startRun(config.tenantId, { id: randomUUID(), deploymentId: deployment.id, trigger, startedAt: now.toISOString(), ...keys });

    if (run === undefined)
    {
        return undefined;
    }

    const loud = announcesRun(trigger);

    if (loud)
    {
        announce(runEventType("started"), run.id, config, now);
    }

    const outcome = await start().catch((error: unknown): RunOutcome =>
    {
        console.error(`[kernel] 배포의 세션을 열지 못했어요(${deployment.id})`, error);

        return { error: { type: "session_create_error", message: "세션을 열지 못했어요. 잠시 뒤 다시 실행해 주세요." } };
    });
    const settled = await config.store.settleRun(config.tenantId, run.id, outcome, now.toISOString()) ?? run;

    if (loud)
    {
        announce(runEventType(settled.status), run.id, config, now);
    }

    if ("error" in outcome && pausesOn(trigger, outcome.error))
    {
        await setDeploymentStatus(deployment.id, "pause", config, now, { type: "error", error: outcome.error });
    }

    return settled;
};

/**
 * 일정이 실행한다. 이 테넌트의 배포 가운데 지금 실행될 예약 시각이 있는 것마다 실행을 잡고 초기 메시지로 세션을 연다. 이번에 잡은 실행을
 * 돌려준다.
 *
 * ⚠ 실행하는 쪽이 늦어도 유예(90초) 안의 마지막 시각 하나만 실행된다. 지난 실행은 몰아서 실행하지 않는다.
 * ⚠ 로그인이 들어오기 전이라 이 창의 테넌트 하나만 본다. 여러 테넌트를 실행할 때는 테넌트마다 호출한다.
 */
export const tick = async (config: KernelConfig, now: Date = new Date(), graceMs: number = GRACE_MS): Promise<ReadonlyArray<DeploymentRun>> =>
{
    const runs: Array<DeploymentRun> = [];

    for (const deployment of await config.store.listInstances(config.tenantId))
    {
        const due = dueAt(deployment, now, graceMs);
        const message = deployment.initialMessage;

        if (due === undefined)
        {
            continue;
        }

        const run = await runOnce(deployment, "schedule", { scheduledAt: due.toISOString() }, async () => (message === undefined ? { error: MISSING_MESSAGE } : openWith(deployment, { text: message }, config)), config, now);

        if (run !== undefined)
        {
            runs.push(run);
        }
    }

    return [...runs, ...await wakeForApps(config, now)];
};

/**
 * 앱이 청한 재실행(9단계의 `schedule`) 가운데 때가 온 것마다 그 배포를 실행한다. 실행한 실행을 돌려준다.
 *
 * ⚠ 앱 이벤트(8b)와 같은 길(`wakeByEvent`)을 지난다. 웹훅 실행이고, 이벤트 번호가 `app-schedule/<번호>` 라 실행하는 쪽이 둘이어도 실행은
 *    하나이며, 같은 분의 일정 실행과 겹치지 않는다. 멈춘 배포 · 보관한 배포 · 없는 배포의 것은 건너뛴 것으로 끝낸다.
 * ⚠ 일정과 달리 늦게 와도 버리지 않는다. 한 번만 청한 것이라 서버가 꺼져 있다 켜지면 그때 실행한다.
 */
const wakeForApps = async (config: KernelConfig, now: Date): Promise<ReadonlyArray<DeploymentRun>> =>
{
    const runs: Array<DeploymentRun> = [];

    for (const wake of await config.store.dueAppWakes(config.tenantId, now.toISOString()))
    {
        const deployment = await config.store.getInstance(config.tenantId, wake.deploymentId);
        const event = deployment === undefined ? undefined : appWakeEvent(wake, deployment);
        const result = event === undefined ? undefined : await wakeByEvent(wake.deploymentId, { id: event.eventId, body: event.body, text: event.text, source: event.source }, config, now);
        const run = result?.kind === "ran" ? result.run : undefined;

        await config.store.settleAppWake(config.tenantId, wake.id, {
            status: result?.kind === "ran" || result?.kind === "duplicate" ? "fired" : "skipped",
            ...(run === undefined ? {} : { runId: run.id }),
            now: now.toISOString(),
        });

        if (run !== undefined)
        {
            runs.push(run);
        }
    }

    return runs;
};

/**
 * 배포를 지금 실행한다(Console 의 「지금 실행」). 초기 메시지로 세션을 열고 수동 실행으로 남긴다.
 *
 * ⚠ **「지금 실행」은 배포의 실행이다**(사람의 결정, 2026-11-06). 일정 · 웹훅 · 앱 이벤트로 실행한 실행과 같이 조직의 청중으로 셈하고, 누른 사람은
 *    그 실행을 시작한 사람(첫 메시지의 `by`)으로만 남아 그 턴의 승인을 한다. 누른 사람의 DM 으로 셈하면 그 배포가 맡은 채널의 공간에 쓰지 못한다.
 * 없는 배포 · 보관한 배포 · 초기 메시지가 없는 배포면 실행을 남기지 않고 `undefined` 다. 멈춘 배포도 지금 실행은 된다.
 */
export const runDeployment = async (instanceId: string, config: KernelConfig, now: Date = new Date()): Promise<StartedSession | "view-only" | undefined> =>
{
    const deployment = await config.store.getInstance(config.tenantId, instanceId);
    const message = deployment?.initialMessage;

    // ⚠ 다른 사람이 만든 프로젝트를 맡은 배포의 턴은 그 사람의 연결로 돈다. 보기만 하는 사람이 그 턴을 띄우지 못한다(2026-11-18)
    if (deployment !== undefined && !await controlsDeployment(instanceId, config))
    {
        return "view-only";
    }

    if (deployment === undefined || message === undefined || !acceptsTrigger(deployment.status, "manual"))
    {
        return undefined;
    }

    const run = await runOnce(deployment, "manual", {}, () => openWith(deployment, { text: message }, config), config, now);

    return run?.sessionId === undefined ? undefined : { id: run.sessionId, mode: config.mode };
};

/** 웹훅의 본문을 첨부 파일 하나로 옮긴다. JSON 이면 `<이름>.json`, 아니면 `<이름>.txt` 다. 빈 본문은 붙이지 않는다 */
const payloadOf = (body: string, name: string): { readonly parsed: unknown; readonly uploads: ReadonlyArray<Upload> } =>
{
    if (body.trim() === "")
    {
        return { parsed: undefined, uploads: [] };
    }

    const data = Buffer.from(body, "utf8").toString("base64");

    const parsed = decodeJson(body);

    return Option.isSome(parsed)
        ? { parsed: parsed.value, uploads: [{ name: `${name}.json`, mediaType: "application/json", data }] }
        : { parsed: body, uploads: [{ name: `${name}.txt`, mediaType: "text/plain", data }] };
};

/**
 * 웹훅의 말을 보낸다. 마지막 세션을 잇는 배포는 그 세션에 이어 말하고, 그 세션이 없으면 새로 연다.
 *
 * ⚠ **잇는 세션은 배포의 실행으로 연 세션뿐이다**(보안 리뷰 2026-11-08). 사람이 연 세션(DM)이나 채널의 세션을 이으면 밖에서 온 말이 그 대화를 보는
 *    사람의 범위로 실행되어, 그 사람만 볼 수 있는 채널 · 드라이브 · 기억을 꺼낸다(12b).
 */
const deliver = async (deployment: Instance, message: OutgoingMessage, target: HookTarget, config: KernelConfig): Promise<RunOutcome> =>
{
    const sessions = target === "latest_session" ? await config.store.listSessions(config.tenantId, { instanceId: deployment.id }) : [];
    const latest = sessions.find((session) => session.openedBy === undefined && session.header.dm !== true && session.threadId === undefined && session.projectId === undefined && session.header.channel === undefined);

    if (latest !== undefined && (await sendMessage(latest.id, message, config)) !== "missing")
    {
        return { sessionId: latest.id };
    }

    return openWith(deployment, message, config);
};

export type EventResult =
    | { readonly kind: "missing" }
    | { readonly kind: "inactive"; readonly status: DeploymentStatus }
    | { readonly kind: "duplicate" }
    | { readonly kind: "ran"; readonly run: DeploymentRun };

/** 배포를 실행하는 이벤트 하나. 말 · 이을 곳 · 출처를 주지 않으면 배포의 들어오는 웹훅과 같이 다룬다 */
export interface WakeEvent
{
    /** 실행의 이벤트 번호. 같은 배포에서 같은 번호는 한 번만 실행으로 잡힌다 */
    readonly id: string;
    readonly body: string;
    /** 보낼 말. 없으면 본문의 `message`, 그다음 초기 메시지다 */
    readonly text?: string;
    /** 새 세션을 열지 마지막 세션을 이을지. 없으면 배포가 선택한 대로다 */
    readonly target?: HookTarget;
    /** 설치한 앱이 실행했으면 그 앱. MCP Events 의 이벤트이면 본문이 `app-event.json`, 앱이 청한 재실행이면 `app-schedule.json` 으로 붙는다 */
    readonly source?: RunSource;
    /** 본문을 붙일 첨부 파일의 이름(확장자 없이). 없으면 `webhook` 이고, 앱이 실행했으면 `app-event` · `app-schedule` 다 */
    readonly attachment?: string;
    /** 실행한 턴의 모델 · 노력 · 권한 방식. 없으면 커널의 기본값이다 */
    readonly options?: TurnOptions;
}

/**
 * 이벤트 하나로 배포를 실행한다. 어떻게 인증했는지는 묻지 않는다. 서명을 확인한 웹훅(`receiveHook`)과, 설치한 앱의 MCP Events 를 받아
 * 구독에 짝지은 콜백(`receiveAppEvent`)이 호출한다.
 *
 * ⚠ 말은 주어진 `text`, 본문의 `message`, 초기 메시지 턴이다. 셋 다 없으면 실패한 실행을 남기되 배포를 멈추지는 않는다.
 * ⚠ 본문은 첨부 파일 하나로 붙인다. 배포가 선택한 대로 새 세션을 열거나(기본) 마지막 세션에 이어 말한다.
 * ⚠ 같은 이벤트 번호로 다시 온 이벤트는 실행을 다시 잡지 않는다(`duplicate`).
 */
export const wakeByEvent = async (deploymentId: string, event: WakeEvent, config: KernelConfig, now: Date = new Date()): Promise<EventResult> =>
{
    const deployment = await config.store.getInstance(config.tenantId, deploymentId);

    if (deployment === undefined)
    {
        return { kind: "missing" };
    }

    if (!acceptsTrigger(deployment.status, "webhook"))
    {
        return { kind: "inactive", status: deployment.status };
    }

    const { parsed, uploads } = payloadOf(event.body, event.attachment ?? (event.source === undefined ? "webhook" : event.source.type === "app_schedule" ? "app-schedule" : "app-event"));
    const text = event.text ?? hookMessage(deployment.initialMessage, parsed);
    const target = event.target ?? deployment.hookTarget;
    const keys = { eventId: event.id, ...(event.source === undefined ? {} : { source: event.source }) };
    const run = await runOnce(deployment, "webhook", keys, async () => (text === undefined ? { error: MISSING_MESSAGE } : deliver(deployment, { text, uploads, ...(event.options === undefined ? {} : { options: event.options }) }, target, config)), config, now);

    return run === undefined ? { kind: "duplicate" } : { kind: "ran", run };
};

export type HookResult = { readonly kind: "rejected"; readonly reason: Exclude<HookVerdict, "ok"> } | Exclude<EventResult, { readonly kind: "missing" }>;

/**
 * 들어오는 웹훅으로 실행한다. Standard Webhooks 서명을 확인한 뒤 `wakeByEvent` 에 넘긴다.
 *
 * ⚠ 없는 배포 · 비밀을 만들지 않은 배포 · 틀린 서명은 모두 같은 거절(`invalid`)로 답한다. 어느 배포가 있는지 밖에서 알 수 없게 한다.
 * ⚠ 같은 `webhook-id` 로 다시 온 요청은 `duplicate` 다. 보낸 쪽이 다시 보내지 않게 창구는 성공으로 답한다.
 */
export const receiveHook = async (deploymentId: string, request: { readonly headers: HookHeaders; readonly body: string }, config: KernelConfig, now: Date = new Date()): Promise<HookResult> =>
{
    const secret = await config.store.getHookSecret(config.tenantId, deploymentId);
    const verdict = secret === undefined ? "invalid" : verifyHook(secret, request.headers, request.body, now);

    if (verdict !== "ok")
    {
        return { kind: "rejected", reason: verdict };
    }

    const result = await wakeByEvent(deploymentId, { id: request.headers.id ?? "", body: request.body }, config, now);

    return result.kind === "missing" ? { kind: "rejected", reason: "invalid" } : result;
};

/**
 * 배포의 웹훅 비밀. 없으면 만들고, `rotate` 면 새로 만들어 앞의 것을 덮는다. 없는 배포면 `undefined` 다.
 *
 * ⚠ 비밀은 배포의 칸에 싣지 않는다. 배포 목록을 읽는 화면에 비밀이 흘러가지 않게, 사람이 「보기」를 누를 때만 이 함수로 읽는다.
 */
export const hookSecret = async (id: string, options: { readonly rotate: boolean }, config: KernelConfig, now: Date = new Date()): Promise<string | "managed" | "view-only" | undefined> =>
{
    if ((await config.store.getInstance(config.tenantId, id)) === undefined)
    {
        return undefined;
    }

    // ⚠ 하모니는 조직이 실행하는 길을 열지 못한다(2026-11-08). 비밀이 없으면 들어오는 웹훅은 서명을 확인하지 못해 받지 않는다
    if (await isManagedDeployment(id, config))
    {
        return "managed";
    }

    // ⚠ 비밀을 가진 사람은 그 배포를 웹훅으로 실행한다. 다른 사람이 만든 프로젝트를 맡은 배포면 그 사람의 연결로 도는 턴이라 보기만 한다(2026-11-18)
    if (!await controlsDeployment(id, config))
    {
        return "view-only";
    }

    const existing = options.rotate ? undefined : await config.store.getHookSecret(config.tenantId, id);

    if (existing !== undefined)
    {
        return existing;
    }

    const secret = newHookSecret();

    return (await config.store.setHookSecret(config.tenantId, id, secret, now.toISOString())) ? secret : undefined;
};

/** 배포의 실행 기록. 최근 것이 앞이다 */
export const deploymentRuns = async (id: string, config: KernelConfig, limit = 20): Promise<ReadonlyArray<DeploymentRun>> =>
    config.store.listRuns(config.tenantId, id, limit);

const holder = globalThis as typeof globalThis & { osPlaygroundScheduler?: () => void };

/**
 * 서버 안에서 일정을 실행한다. `intervalMs` 마다 할 일(`jobs`)을 차례로 호출하고, 앞의 실행하기가 아직 실행되면 이번 것은
 * 건너뛴다. 할 일 하나가 실패해도 다음 할 일은 실행된다. 돌려준 함수로 멈춘다.
 *
 * ⚠ 로컬 개발용이다. 한 프로세스에 하나만 실행된다(`globalThis`). 다시 호출하면 앞의 것을 멈추고 새로 건다.
 */
export const startScheduler = (options: { readonly intervalMs?: number; readonly jobs: ReadonlyArray<() => Promise<unknown>> }): (() => void) =>
{
    holder.osPlaygroundScheduler?.();

    const { jobs } = options;

    let running = false;
    const timer = setInterval(() =>
    {
        if (running)
        {
            return;
        }

        running = true;
        void jobs.reduce<Promise<unknown>>((previous, job) => previous.then(() => job()).catch((error: unknown) => console.error("[kernel] 일정을 실행하지 못했어요", error)), Promise.resolve())
            .finally(() =>
            {
                running = false;
            });
    }, options.intervalMs ?? INTERVAL_MS);

    timer.unref();

    const stop = (): void =>
    {
        clearInterval(timer);

        if (holder.osPlaygroundScheduler === stop)
        {
            delete holder.osPlaygroundScheduler;
        }
    };

    holder.osPlaygroundScheduler = stop;

    return stop;
};
