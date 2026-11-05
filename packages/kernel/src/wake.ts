import { randomUUID } from "node:crypto";

import { acceptsTrigger, announcesRun, dueAt, hookMessage, outboundEvent, pausesOn, runEventType, statusAfter, statusEventType, type DeploymentEventType, type DeploymentRun, type DeploymentStatus, type HookTarget, type Instance, type PausedReason, type RunError, type RunOutcome, type RunTrigger, type StatusAction } from "@os-playground/agents";

import type { Upload } from "./attachments";
import { readConfig, type KernelConfig } from "./config";
import { newHookSecret, verifyHook, type HookHeaders, type HookVerdict } from "./hooks";
import { publish } from "./outbound";
import { sendMessage, startInstanceSession, type OutgoingMessage, type StartedSession } from "./turns";

/**
 * 깨우기(8단계). 사람이 부르지 않아도 배포가 세션을 연다. 일정(cron)과 들어오는 웹훅 둘이 깨우고, 「지금 실행」도 같은 길을 지난다.
 *
 * ⚠ **깨울 때마다 실행 한 줄을 먼저 잡는다.** 장부가 같은 배포의 같은 예약 시각 · 같은 웹훅 사건 번호를 한 번만 받으므로, 깨우는
 *    쪽이 둘이어도(다시 뜬 개발 서버 · 두 번 온 웹훅) 세션은 하나만 선다. 잡은 뒤 세션을 열거나 잇고, 그 결과로 실행을 끝낸다.
 * ⚠ **실행은 세션을 열었는지로 끝난다**(Managed Agents 의 `deployment_run`). 세션이 끝났는지는 그 세션의 사건이 말한다.
 * ⚠ 일정과 웹훅이 깨운 실행은 `deployment_run.*` 사건을 밖으로 알리고(`outbound.ts`), 「지금 실행」은 알리지 않는다.
 *    상태를 바꾸면 `deployment.paused` · `unpaused` · `archived` 를 알린다.
 * ⚠ 시계는 넣어 준다(`now`). 테스트가 9시를 흉내 낼 수 있게 하려는 것이다.
 * ⚠ 서버 안에서 30초마다 깨우는 것은 로컬 개발용이다(`startScheduler`). 배포한 서버는 함수가 잠들기 때문에 Vercel Cron 이나
 *    Workflow 가 같은 `tick` 을 부르게 한다.
 */
const GRACE_MS = 90_000;
const INTERVAL_MS = 30_000;

const MISSING_MESSAGE: RunError = { type: "initial_message_missing_error", message: "초기 메시지가 없어 세션을 열지 못했어요. 배포에 초기 메시지를 적어 주세요." };
const MISSING_AGENT: RunError = { type: "agent_missing_error", message: "배포의 에이전트를 찾지 못해 세션을 열지 못했어요." };

const announce = (type: DeploymentEventType, subject: string, config: KernelConfig, now: Date): void =>
    publish(outboundEvent({ id: `whe_${randomUUID().replace(/-/g, "")}`, type, subject, tenantId: config.tenantId, now }));

const opened = (started: StartedSession | undefined): RunOutcome => (started === undefined ? { error: MISSING_AGENT } : { sessionId: started.id });

/** 배포의 초기 메시지로 새 세션을 연다 */
const openWith = async (deployment: Instance, message: OutgoingMessage, config: KernelConfig): Promise<RunOutcome> =>
    opened(await startInstanceSession(deployment.id, message, config));

export type StatusResult = Instance | "archived" | undefined;

/** 상태를 바꾼다(일시 중지 · 다시 시작 · 보관). 없는 배포는 `undefined`, 보관한 배포는 바꾸지 않고 `archived` 다 */
export const setDeploymentStatus = async (id: string, action: StatusAction, config: KernelConfig = readConfig(), now: Date = new Date(), reason?: PausedReason): Promise<StatusResult> =>
{
    const deployment = await config.store.getInstance(config.tenantId, id);

    if (deployment === undefined)
    {
        return undefined;
    }

    const change = statusAfter(deployment.status, action, reason);

    if (change === undefined)
    {
        return "archived";
    }

    const updated = await config.store.updateInstance(config.tenantId, id, change, now.toISOString());

    if (updated !== undefined && updated !== "archived")
    {
        announce(statusEventType(action), id, config, now);
    }

    return updated;
};

/** 웹훅이 오면 새 세션을 열지, 마지막 세션에 이어 말할지 바꾼다 */
export const setHookTarget = async (id: string, hookTarget: HookTarget, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<StatusResult> =>
    config.store.updateInstance(config.tenantId, id, { hookTarget }, now.toISOString());

/**
 * 실행 하나. 실행을 잡고, `start` 로 세션을 열거나 이은 뒤 그 결과로 끝낸다. 이미 잡힌 실행이면 `undefined` 다.
 * 일정이 깨웠는데 고쳐야만 다시 돌 수 있는 실패면 그 오류를 까닭으로 배포를 멈춘다.
 */
const runOnce = async (deployment: Instance, trigger: RunTrigger, keys: Pick<DeploymentRun, "scheduledAt" | "eventId">, start: () => Promise<RunOutcome>, config: KernelConfig, now: Date): Promise<DeploymentRun | undefined> =>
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
 * 일정이 깨운다. 이 테넌트의 배포 가운데 지금 돌 예약 시각이 있는 것마다 실행을 잡고 초기 메시지로 세션을 연다. 이번에 잡은 실행을
 * 돌려준다.
 *
 * ⚠ 깨우는 쪽이 늦어도 유예(90초) 안의 마지막 시각 하나만 돈다. 지난 실행은 몰아서 돌리지 않는다.
 * ⚠ 로그인이 들어오기 전이라 이 창의 테넌트 하나만 본다. 여러 테넌트를 돌릴 때는 테넌트마다 부른다.
 */
export const tick = async (config: KernelConfig = readConfig(), now: Date = new Date(), graceMs: number = GRACE_MS): Promise<ReadonlyArray<DeploymentRun>> =>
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

    return runs;
};

/**
 * 배포를 지금 실행한다(Console 의 「지금 실행」). 초기 메시지로 세션을 열고 수동 실행으로 남긴다.
 * 없는 배포 · 보관한 배포 · 초기 메시지가 없는 배포면 실행을 남기지 않고 `undefined` 다. 멈춘 배포도 지금 실행은 된다.
 */
export const runDeployment = async (instanceId: string, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<StartedSession | undefined> =>
{
    const deployment = await config.store.getInstance(config.tenantId, instanceId);
    const message = deployment?.initialMessage;

    if (deployment === undefined || message === undefined || !acceptsTrigger(deployment.status, "manual"))
    {
        return undefined;
    }

    const run = await runOnce(deployment, "manual", {}, () => openWith(deployment, { text: message }, config), config, now);

    return run?.sessionId === undefined ? undefined : { id: run.sessionId, mode: config.mode };
};

/** 웹훅의 본문을 첨부 파일 하나로 옮긴다. JSON 이면 `webhook.json`, 아니면 `webhook.txt` 다. 빈 본문은 붙이지 않는다 */
const payloadOf = (body: string): { readonly parsed: unknown; readonly uploads: ReadonlyArray<Upload> } =>
{
    if (body.trim() === "")
    {
        return { parsed: undefined, uploads: [] };
    }

    const data = Buffer.from(body, "utf8").toString("base64");

    try
    {
        const parsed: unknown = JSON.parse(body);

        return { parsed, uploads: [{ name: "webhook.json", mediaType: "application/json", data }] };
    }
    catch
    {
        return { parsed: body, uploads: [{ name: "webhook.txt", mediaType: "text/plain", data }] };
    }
};

/** 웹훅의 말을 보낸다. 마지막 세션을 잇는 배포는 그 세션에 이어 말하고, 그 세션이 없으면 새로 연다 */
const deliver = async (deployment: Instance, message: OutgoingMessage, config: KernelConfig): Promise<RunOutcome> =>
{
    const [latest] = deployment.hookTarget === "latest_session" ? await config.store.listSessions(config.tenantId, { instanceId: deployment.id }) : [];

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

/**
 * 사건 하나로 배포를 깨운다. 어떻게 인증했는지는 묻지 않는다. 지금은 서명을 확인한 웹훅(`receiveHook`)이 부르고, 뒤에 설치한 앱의
 * MCP Events 를 받는 길도 사건을 배포에 짝지은 뒤 이 함수를 부른다.
 *
 * ⚠ 말은 본문의 `message` 가 먼저이고 없으면 초기 메시지다. 둘 다 없으면 실패한 실행을 남기되 배포를 멈추지는 않는다.
 * ⚠ 본문은 첨부 파일 하나로 붙인다. 배포가 고른 대로 새 세션을 열거나(기본) 마지막 세션에 이어 말한다.
 * ⚠ 같은 사건 번호로 다시 온 사건은 실행을 다시 잡지 않는다(`duplicate`).
 */
export const wakeByEvent = async (deploymentId: string, event: { readonly id: string; readonly body: string }, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<EventResult> =>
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

    const { parsed, uploads } = payloadOf(event.body);
    const text = hookMessage(deployment.initialMessage, parsed);
    const run = await runOnce(deployment, "webhook", { eventId: event.id }, async () => (text === undefined ? { error: MISSING_MESSAGE } : deliver(deployment, { text, uploads }, config)), config, now);

    return run === undefined ? { kind: "duplicate" } : { kind: "ran", run };
};

export type HookResult = { readonly kind: "rejected"; readonly reason: Exclude<HookVerdict, "ok"> } | Exclude<EventResult, { readonly kind: "missing" }>;

/**
 * 들어오는 웹훅으로 깨운다. Standard Webhooks 서명을 확인한 뒤 `wakeByEvent` 에 넘긴다.
 *
 * ⚠ 없는 배포 · 비밀을 만들지 않은 배포 · 틀린 서명은 모두 같은 거절(`invalid`)로 답한다. 어느 배포가 있는지 밖에서 알 수 없게 한다.
 * ⚠ 같은 `webhook-id` 로 다시 온 요청은 `duplicate` 다. 보낸 쪽이 다시 보내지 않게 창구는 성공으로 답한다.
 */
export const receiveHook = async (deploymentId: string, request: { readonly headers: HookHeaders; readonly body: string }, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<HookResult> =>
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
export const hookSecret = async (id: string, options: { readonly rotate: boolean }, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<string | undefined> =>
{
    if ((await config.store.getInstance(config.tenantId, id)) === undefined)
    {
        return undefined;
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
export const deploymentRuns = async (id: string, config: KernelConfig = readConfig(), limit = 20): Promise<ReadonlyArray<DeploymentRun>> =>
    config.store.listRuns(config.tenantId, id, limit);

const holder = globalThis as typeof globalThis & { osPlaygroundScheduler?: () => void };

/**
 * 서버 안에서 일정을 깨운다. `intervalMs` 마다 `tick` 을 부르고, 앞의 깨우기가 아직 돌면 이번 것은 건너뛴다. 돌려준 함수로 멈춘다.
 *
 * ⚠ 로컬 개발용이다. 한 프로세스에 하나만 돈다(`globalThis`). 다시 부르면 앞의 것을 멈추고 새로 건다.
 */
export const startScheduler = (options: { readonly intervalMs?: number } = {}): (() => void) =>
{
    holder.osPlaygroundScheduler?.();

    let running = false;
    const timer = setInterval(() =>
    {
        if (running)
        {
            return;
        }

        running = true;
        void tick()
            .catch((error: unknown) => console.error("[kernel] 일정을 깨우지 못했어요", error))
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
