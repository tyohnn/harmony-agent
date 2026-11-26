import { orgToolGates, specOf, type Briefing, type AgentInstance } from "@os-playground/agents";
import { speakerOf, unattendedTurn, type AppContext } from "@os-playground/session";

import { skillPlugins } from "./app-bundles";
import { appTurn, widgetImages } from "./app-turn";
import { filesOf } from "./app-files";
import { loggedAs } from "./failure";
import { listApps } from "./apps";
import { droppedAppsOf, seatLoad } from "./seat-load";
import { briefingFor } from "./channel-briefing";
import type { KernelConfig } from "./config";
import { environmentOfTurn, seatSecrets } from "./environments";
import { definitionOptions, runsCommandHooks } from "./instances";
import { turnMemory } from "./memory-turn";
import { rulesPrompt, withRules } from "./project-rules";
import { turnRules } from "./permission-rules";
import { runReal } from "./real";
import type { LiveSession, PreparedMessage, TurnHandle } from "./registry";
import type { RunContext } from "./run";
import { seatKey, type RunnerHost, type SeatComputer } from "./runner/host";
import { runnerHost } from "./runner/select";
import { seatDrive } from "./seat-drive";
import { seatDriveMirrors } from "./seats";
import { withSessionRunner } from "./runner";
import { withSessionCredentials } from "./session-spec";
import type { SliceDeadlines, SliceOutcome } from "./slice";
import { SYSTEM_TOOLS } from "./system-tools/index";
import { builtinSkillPlugin, withBuiltinSkills } from "./workflow/skill-plugin";
import { systemToolNames, systemTurn } from "./system-tools/turn";
import { turnTranscripts } from "./transcripts";
import { proxyForTurn } from "./turn-proxy";
import { prepareTurnFolders } from "./turn-folders";
import { withoutOffSkills } from "./toggles";


/** 앱 통째를 가리키는 이름(`mcp__<앱>`)은 그 앱의 도구 모두를 가리키는 접두(`mcp__<앱>__`)로 바꾼다. 「항상 허용」의 규칙을 거를 때 쓴다(`mustAsk` 의 모양) */
const wholeServer = (name: string): string => (name.startsWith("mcp__") && name.split("__").length === 2 ? `${name}__` : name);

/**
 * 실물 턴의 몸통(`turns.ts` 에서 떼어 냈다). 서버가 턴을 조합해(자리 · 드라이브 · 앱 · 스킬 · 메모리 · 시스템 도구 · 대리 창구) 실행기를 실행한다.
 * 한 서버에서 끝까지 실행되는 턴과 Workflow 의 단계로 나눠 실행되는 조각(`durable.ts`)이 함께 쓴다.
 *
 * ⚠ **이어 가는 조각(`carry`)은 사람의 메시지를 다시 싣지 않는다.** 모델 입력은 문맥(`context.prompt`)의 이어 가기 글이고, 첨부 · 발췌 · 화면이 붙여 둔
 *    문맥 · 브리핑은 첫 조각에만 싣는다. SDK 의 대화는 `resume` 으로 잇는다.
 */
export interface RealTurnInput
{
    readonly message: PreparedMessage;
    readonly handle: TurnHandle;
    /** 사람의 메시지를 내기 전에 화면이 붙여 둔 문맥. `user.said` 가 비우므로 그 앞에서 접어 넘긴다 */
    readonly appContext: ReadonlyArray<AppContext>;
    readonly briefing?: Briefing;
    readonly slice?: SliceDeadlines;
    /** 이어 가는 조각이면 `true` */
    readonly carry?: boolean;
    /** 실행기 어댑터. 주지 않으면 이 서버의 것(`runner/local.ts` 의 `runnerHost`)이다 */
    readonly host?: RunnerHost;
}

/** 이 세션에서 SDK 가 마지막으로 알려 준 세션 번호. 실물 세션을 이어 갈 때 `resume` 에 준다 */
const sdkSessionOf = (session: LiveSession): string | undefined =>
    session.events.map((timed) => timed.event).reduce<string | undefined>((found, event) => (event.kind === "session.started" ? event.sessionId : found), undefined);

/**
 * 자리의 컴퓨터 규격. 고용한 에이전트의 컴퓨터가 뜬 설정을 따르고(환경을 고쳐도 「새 설정으로 다시 띄우기」 전에는 그대로다, `computers.ts`), 컴퓨터가 없으면
 * 고용한 에이전트가 가리키는 환경이다. 환경이 적히지 않은 고용한 에이전트와 고용한 에이전트 없는 세션은 그 턴의 실행 주체의 기본 환경이다
 * (세션에 적는 환경과 같다, `environments.ts` 의 `environmentOfTurn`).
 *
 * ⚠ 읽지 못하면 호출하는 쪽이 `undefined` 로 넘기고, 샌드박스 어댑터는 꼭 닿을 호스트만 연 Limited 로 켠다. 모든 호스트로 열지 않는다.
 */
export const seatComputer = async (deployment: AgentInstance | undefined, config: KernelConfig): Promise<SeatComputer> =>
{
    const computer = deployment?.environmentId === undefined ? undefined : await config.store.getComputer(config.tenantId, deployment.id);
    const spec = computer?.spec ?? specOf(await environmentOfTurn(deployment, config));

    return { vcpus: spec.computer.resources.vcpus, networking: spec.config.networking };
};

/** 채널 스레드의 세션이면 그 턴의 브리핑을 짓고 `channel.briefed` 로 남긴다. 짓지 못해도 턴은 실행된다(브리핑 없이) */
export const briefTurn = async (session: LiveSession, config: KernelConfig, context: RunContext): Promise<Briefing | undefined> =>
{
    const instance = session.instance;
    const briefing = instance === undefined ? undefined : await briefingFor(session, await systemToolNames(session.id, instance.record.id, config), config).catch((error: unknown) =>
    {
        console.error(`[kernel] 채널 브리핑을 짓지 못했어요(${session.id})`, error);

        return undefined;
    });

    if (briefing !== undefined)
    {
        context.emit({ kind: "channel.briefed", mode: briefing.mode, text: briefing.text, tokens: briefing.tokens, cut: [...briefing.cut] });
    }

    return briefing;
};

/** 실물 턴 하나(또는 조각 하나)를 실행한다. 바뀐 파일(`files.changed`)은 드라이브에 올릴 때 낸다(`seat-drive.ts`) */
export const realTurn = async (session: LiveSession, config: KernelConfig, context: RunContext, input: RealTurnInput): Promise<SliceOutcome> =>
{
    const { message, handle, briefing } = input;
    const instance = session.instance;
    const appContext = input.carry === true ? [] : input.appContext;

    if (config.route === "none")
    {
        context.emit({ kind: "session.failed", message: "실물 세션을 열 키가 없어요. CLAUDE_API_KEY 를 넣어 주세요." });

        return { kind: "finished" };
    }

    const seat = seatKey(session.id, instance?.record.id, session.seat);
    // ⚠ 환경이 적히지 않은 고용한 에이전트와 고용한 에이전트 없는 세션의 턴은 실행 주체의 기본 환경으로 돈다(2026-11-19, `environmentOfTurn`). 작업 폴더 · 규격 · 비밀이 이 설정을 읽는다
    const starter = speakerOf(message)?.userId;
    const runnerConfig = await withSessionRunner(session.id, config, starter ?? null);
    // ⚠ 작업 폴더는 처음 설 때 환경의 저장소로 펼친다(`turn-folders.ts`). 받지 못하면 턴을 시작하지 않고 이유를 알린다
    const folders = await prepareTurnFolders({ id: session.id, home: session.home === true, cwd: session.places.cwd, seat, ...(instance === undefined ? {} : { instanceId: instance.record.id }) }, runnerConfig);

    if (folders.kind === "unavailable")
    {
        context.emit({ kind: "session.failed", message: folders.reason });

        return { kind: "finished" };
    }

    const { seatDisk, seed } = folders;
    const host = input.host ?? runnerHost(config);
    // ⚠ 고용한 에이전트의 세션은 그 자리의 디스크에 공간을 맞춘다(`seat-drive.ts`). 맞추지 못해도 턴은 실행된다(드라이브 없이)
    // ⚠ 자리 사이를 막지 않는 호스트(여러 사람이 쓰는 배포한 서버)에서는 디스크에 다운로드하지 않는다(`seatDriveMirrors`, Vercel 보안 리뷰 #28). 자리마다 기계를 나누는 샌드박스는 맞춘다
    const drive = instance === undefined || seatDisk === undefined || !seatDriveMirrors(process.env, host.isolatesSeats === true) ? undefined : await seatDrive(session.id, { id: instance.record.id, name: instance.record.name }, seatDisk, config).catch((error: unknown) =>
    {
        console.error(`[kernel] 자리의 드라이브를 정하지 못했어요(${session.id})`, error);

        return undefined;
    });

    const resume = sdkSessionOf(session);
    const computer = host.isolatesSeats !== true ? undefined : await seatComputer(instance?.record, runnerConfig).catch((error: unknown) =>
    {
        console.error(`[kernel] 자리의 컴퓨터 규격을 읽지 못했어요(${session.id})`, error);

        return undefined;
    });
    // ⚠ 비밀은 그 턴의 실행 주체가 환경의 주인이고, 그 턴을 시작한 사람이 있으면 실행 주체와 같으며, 그 자리에서 턴을 시작하는 사람이 실행 주체 하나뿐일 때만 싣는다(프로젝트 채널 · 사람이 연 세션 · 사람 없이 연 그 프로젝트를 맡은 고용한 에이전트의 세션, `seatSecrets`, 보안 리뷰 2026-11-19)
    // ⚠ 환경의 비밀은 자리마다 기계를 나누는 호스트(샌드박스)에만 싣는다. 나누지 않는 호스트(자식 프로세스 · 같은 프로세스)에서는 다른 턴 · 다른 조직의
    //   셸이 같은 기계의 프로세스 환경을 읽을 수 있다(보안 리뷰 2026-11-08, 드라이브의 #28 과 같은 이유). 읽지 못하면 비밀 없이 실행된다. 이유에는 값이 없다
    const secrets = host.isolatesSeats !== true ? undefined : await seatSecrets(instance?.record, session.seat, starter, runnerConfig).catch((error: unknown) =>
    {
        console.error(`[kernel] 환경의 비밀을 풀지 못했어요(${session.id})`, error instanceof Error ? error.message : "");

        return undefined;
    });
    // ⚠ 고용한 에이전트의 세션은 정의에 적힌 앱(칸이 없는 옛 정의는 실행 주체가 추가한 앱 모두) · 조직 앱의 스킬을 싣고 그 세션의 자리(채널)에서 끈 것만 뺀다(2026-11-18, `seat-load.ts`).
    //   고용한 에이전트 없는 세션은 추가한 앱을 모두 싣는다
    // ⚠ 턴은 실행 주체(`runner.ts`)가 추가한 앱과 그 사람의 연결로 실행된다(2026-11-18). 정의가 적었어도 실행 주체가 추가하지 않은 앱은 싣지 않고 알린다
    const definitionApps = instance?.definition?.apps;
    const loadedSeat = await seatLoad(session.id, instance === undefined ? undefined : { id: instance.record.id, ...(definitionApps === undefined ? {} : { definitionApps }) }, await listApps(runnerConfig), runnerConfig);
    const apps = loadedSeat.apps;

    if (loadedSeat.missing.length > 0)
    {
        context.emit({ kind: "apps.missing", apps: loadedSeat.missing });
    }

    // ⚠ 사람이 `@` 로 선택한 것을 싣는 길은 DM 과 함께 걷었다(2026-11-17). 말의 `mentions` 는 이벤트에만 남는다
    const turnApps = await appTurn(apps, session.id, context, { ...await withSessionCredentials(session.id, config), ...(runnerConfig.runner === undefined ? {} : { runner: runnerConfig.runner }) });
    const droppedApps = droppedAppsOf(loadedSeat, turnApps);

    // ⚠ 정의가 적었지만 싣지 못한 앱(추가하지 않음 · 연결하지 않음)도 스킬처럼 서버 기록에 남긴다. 추가하지 않은 앱은 위의 `apps.missing` 으로도 알린다
    if (instance !== undefined && droppedApps.length > 0)
    {
        console.warn(`[kernel] 정의의 앱을 싣지 않았어요(${session.id}): ${droppedApps.map((dropped) => `${dropped.appId}(${dropped.reason})`).join(", ")}`);
    }

    const appSkills = await skillPlugins(loadedSeat.skillApps, runnerConfig);
    // ⚠ 고용한 에이전트가 연 세션에는 하모니의 기본 스킬(`harmony:workflow`)을 늘 싣는다(2026-11-26). 켜고 끄는 자리가 없다
    const builtin = instance === undefined ? undefined : builtinSkillPlugin(config.root);
    const plugins = [...appSkills.plugins, ...loadedSeat.skills.plugins, ...(builtin === undefined ? [] : [builtin])];
    const names = [...appSkills.names, ...loadedSeat.skills.names];
    // ⚠ 메모리는 그 세션의 자격으로 읽는다. 시스템 프롬프트의 메모리는 세션을 열 때 고정한 글이고, 그 뒤 바뀐 메모리는 이 턴 입력 앞에 붙는다
    //   (`memory-turn.ts`). 이어 가는 조각은 바뀐 메모리를 다시 싣지 않는다. 읽지 못해도 턴은 실행된다(메모리 없이)
    const loaded = instance === undefined ? undefined : await turnMemory({ sessionId: session.id, instanceId: instance.record.id, events: session.events.map((timed) => timed.event), announce: input.carry !== true }, config, (event) => context.emit(event)).catch((error: unknown) =>
    {
        console.error(`[kernel] 메모리를 읽지 못했어요(${session.id})`, error);

        return undefined;
    });
    // ⚠ 규칙(프로젝트 → 에이전트)은 턴마다 읽어 에이전트 정의의 지침 뒤 · 메모리 앞에 싣는다(`project-rules.ts`). 읽지 못해도 턴은 실행된다(규칙 없이)
    const ruleText = instance === undefined ? undefined : await rulesPrompt(session.seat, instance.definition, config).catch((error: unknown) =>
    {
        console.error(`[kernel] 규칙을 읽지 못했어요(${session.id})`, error);

        return undefined;
    });
    const memory = withRules(ruleText, loaded?.system);
    const preface = [briefing?.text, loaded?.changes].filter((part) => part !== undefined && part !== "").join("\n\n");
    // ⚠ 도구 권한은 조직의 상한(`turnApps`) ∧ 고용한 에이전트의 값이다(2026-11-18). 두 쪽을 따로 싣고 클로드 코드가 막기 > 묻기 > 허용 차례로 더 좁은 쪽을 남긴다.
    //   고용한 에이전트 없이 연 세션은 에이전트 정의가 없어 조직의 상한과 기본(자동)만이다.
    // ⚠ 그 자리에서 끈 스킬은 SDK 의 스킬 필터에서 뺀다. 실린 스킬은 에이전트 정의의 앱 가운데 실린 앱의 스킬뿐이다(`toggles.ts`)
    // ⚠ 앱과 연결은 실행 주체(`runnerOf`)의 것이다(2026-11-18). 도구 권한도 그 사람이 추가한 앱의 도구에 건다
    // ⚠ 도구 권한은 턴마다 DB 에서 다시 읽는다. 세션을 연 뒤 고용한 사람이 바꾼 권한도 다음 턴부터 걸린다. 읽지 못하면 세션을 열 때의 값이다
    const fresh = instance === undefined ? undefined : await config.store.getAgentInstance(config.tenantId, instance.record.id).catch(loggedAs(`고용한 에이전트의 도구 권한을 다시 읽지 못했어요(${session.id})`, undefined));
    const permissions = (fresh ?? instance?.record)?.toolPermissions;
    // ⚠ 말한 사람이 없는 말(트리거 · 전한 말 · 스레드 끝 알림 · 재실행)로 시작한 턴은 사람이 없는 턴이라 고용한 에이전트와 조직의 늘 묻기를 허용으로
    //   싣는다(2026-11-18, 2026-11-19 에 넓혔다, 도메인의 `unattendedTurn` · `orgToolGates`). 어느 겹의 끄기 · 막기든 그대로 막는다
    const presence = unattendedTurn(message) ? "unattended" as const : "attended" as const;
    const org = orgToolGates({ allowed: turnApps.allowedTools, ask: turnApps.alwaysAsk }, presence);
    const deploymentTools = { ...(permissions === undefined ? {} : { permissions }), apps: Object.entries(turnApps.tools).map(([id, tools]) => ({ id, tools })), presence };
    const definition = instance?.definition === undefined ? undefined : withBuiltinSkills(withoutOffSkills(definitionOptions(instance.definition, memory, deploymentTools, runsCommandHooks(instance.record)), names, loadedSeat.off));

    const system = await systemTurn(session.id, instance?.record.id, config, SYSTEM_TOOLS);
    // ⚠ 모델의 키와 앱 서버의 키는 실행기에 주지 않고 서버의 대리 창구 뒤에 둔다(`turn-proxy.ts`). `os` 서버는 키 없이 실행기의 연결로 잇으므로 넣지 않는다
    const proxy = await proxyForTurn({ sessionId: session.id, sdkEnv: config.sdkEnv, servers: { ...turnApps.servers } }, config, () => system?.release());
    // ⚠ 「항상 허용」의 규칙은 이 턴을 시작한 사람이 이 자리에서 허락해 둔 것만 싣는다(2026-11-11). 시작한 사람은 그 말을 한 사람이다(`registry.ts` 의 `starterOf` 와 같다)
    //   조직 · 고용한 에이전트가 「늘 묻기」로 정한 도구의 규칙은 DB 에 있어도 싣지 않는다(훅이 묻는 것과 같은 목록). 고용한 에이전트가 끈 도구의 규칙도 싣지 않는다:
    //   세션의 「항상 허용」은 고용한 에이전트가 막은 도구를 풀지 못한다
    const rules = await turnRules(seat, starter, [...turnApps.alwaysAsk, ...(definition?.alwaysAsk ?? []), ...(definition?.disallowedTools ?? []).map(wholeServer)], config);
    let outcome: SliceOutcome;

    // ⚠ 시스템 도구의 턴은 끝나면 창구의 DB 에서 삭제한다. 그 뒤로는 연결에 끼워 넣은 호출도 처리하지 않는다(`system-tools/remote.ts`)
    try
    {
        outcome = await runReal(turnApps.context, config, {
            ...(resume === undefined ? {} : { resume }),
            ...(message.options === undefined ? {} : { options: message.options }),
            // ⚠ 화면 상태의 imageIds 는 사람의 그림 첨부와 같은 길로 모델에 그림으로 간다. 이벤트(`user.said`)에는 적지 않는다
            attachments: input.carry === true ? [] : [...message.attachments, ...widgetImages(appContext, filesOf(session.id, session.events.map((timed) => timed.event)))],
            excerpts: input.carry === true ? [] : message.excerpts,
            ...(definition === undefined ? {} : { definition }),
            ...(instance?.record.budgetUsd === undefined ? {} : { budgetUsd: instance.record.budgetUsd }),
            ...(apps.length === 0 && appContext.length === 0
                ? {}
                : { apps: { servers: turnApps.servers, allowedTools: org.allowed, disallowedTools: turnApps.disallowedTools, alwaysAsk: org.ask, context: appContext, observe: turnApps.observe, prepareInput: turnApps.prepareInput, afterTool: turnApps.afterTool, ...(turnApps.note === undefined || input.carry === true ? {} : { note: turnApps.note }) } }),
            ...(system === undefined ? {} : { system }),
            ...(proxy === undefined ? {} : { proxy }),
            ...(plugins.length === 0 ? {} : { plugins }),
            ...(preface === "" ? {} : { briefing: preface }),
            ...(rules === undefined ? {} : { rules }),
            ...(drive === undefined ? {} : { drive }),
            ...(input.slice === undefined ? {} : { slice: input.slice }),
            transcripts: turnTranscripts(session.id, config),
            seat,
            ...(secrets === undefined ? {} : { secrets }),
            ...(computer === undefined ? {} : { computer }),
            ...(seed === undefined ? {} : { seed }),
            onInterrupt: (interrupt) =>
            {
                handle.interrupt = async () =>
                {
                    handle.abort.abort();
                    await interrupt();
                };
            },
            onStopTask: (stop) =>
            {
                handle.stopTask = stop;
            },
        }, host);
    }
    finally
    {
        await Promise.all([system?.release(), proxy?.release()]);
    }

    return outcome;
};
