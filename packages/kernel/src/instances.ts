import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

import { canUseAgent, definitionChange, deploymentToolGates, isManaged, ownsInstance, isMemoryPath, MANAGED_KEY, MEMORY_DIR, type Agent, type AgentConfig, type AgentVersion, type DeploymentToolPermissions, type FileAuthor, type TurnPresence, type AgentInstance, type MemoryStore, type SpaceScope } from "@os-playground/agents";

import { startComputer } from "./computers";
import { ensureTenant, type KernelConfig } from "./config";
import { driveFileHistory, listSpace, readDriveFile, type DriveCaller } from "./drive";
import { chooseEnvironment } from "./environments";
import { moveOldMemory } from "./memory-move";
import { plantsOnServer, seedFolder } from "./workspace";
import { loggedAs } from "./failure";

/**
 * 에이전트 정의와 인스턴스. 에이전트 정의를 만들고 고치면 버전이 쌓이고, 고용하면 인스턴스가 선다(5단계).
 *
 * ⚠ **인스턴스는 에이전트 정의 하나에 자기 홈 폴더와 메모리 저장소를 붙인 것이다.** 같은 에이전트 정의를 둘 고용하면 홈도 저장소도 둘이다.
 *    Managed Agents 가 에이전트 설정 하나에 메모리 저장소를 사람마다 따로 붙이는 방식과 같다.
 * ⚠ **홈 폴더는 저장소 밖, 사람의 홈 아래에 둔다**(`~/.os-playground/homes/<번호>`). 임시 폴더는 다시 켜면 비고, 저장소 안은
 *    에이전트가 이 저장소의 CLAUDE.md 를 읽는다(`workspace.ts`). 처음 고용할 때 본보기 저장소를 펼친다.
 * ⚠ **고용한 에이전트는 환경을 가리키고, 고용할 때 그 고용한 에이전트의 컴퓨터가 환경의 설정으로 선다**(`computers.ts`). 환경을 선택하지 않으면 만든 사람의 기본 환경이다.
 *    보관한 환경과 남의 환경으로는 고용하지 않는다(2026-11-19).
 * ⚠ **보관한 에이전트 정의는 읽기만 한다**(Managed Agents 의 에이전트 보관과 같다, 2026-11-08). 고치지 못하고, 새 에이전트를 고용하지 못하며, 그 에이전트 정의의 고용한 에이전트는 새 세션을 열지 못한다
 *    (`turns.ts` 의 `instanceOptions`). 이미 실행되는 세션은 끝까지 간다. **보관이 고용한 에이전트의 상태를 바꾸지는 않는다**: 고용한 에이전트를 보관하는 것은 끝이라 되돌릴 수 없고
 *    일시 중지는 사람이 건 것으로 읽히기 때문이다. 대신 지금 실행 · 앱이 청한 재실행이 `agent_archived_error` 로 실패한 실행으로 남는다. 고용한 에이전트 화면은 그대로 열린다.
 * ⚠ **메모리는 드라이브 공간의 `memory/` 폴더다(2026-11-06).** 고용한 에이전트의 메모리는 그 고용한 에이전트의 에이전트 공간에 있고, DM 에서 배운 것은 그 DM 공간에 있다.
 *    홈에 펼치지 않고 클로드 코드의 자동 메모리도 끈다. 턴 앞에 커널이 자리마다의 MEMORY.md 와 목록을 시스템 프롬프트나 브리핑에 넣고
 *    (`memory-context.ts`), 에이전트는 메모리 도구로 고친다(`system-tools/memory.ts`). 고용할 때 서는 옛 메모리 저장소는 표의 참조 때문에 남는다.
 * ⚠ 고용한 에이전트의 메모리를 들여다보는 사람은 드라이브의 판정 그대로 본다. 에이전트 공간은 고용한 사람만(2026-11-20), DM 공간은 그 사람 자신만이다.
 * ⚠ **정의는 만든 사람의, 고용한 에이전트는 고용한 사람의 것이다**(2026-11-20, 도메인의 `canUseAgent` · `ownsInstance`). 사람이 부르면 목록 · 읽기 · 고치기 ·
 *    보관 · 고용 모두 주인의 것만 다루고, 남의 것은 조직 소유자에게도 없는 것(`undefined`)이다. 사람 없이(시스템) 부르면 조직의 것 모두를 읽되,
 *    사람 없이 정의를 만들거나(던진다) 고용하지는(`undefined`) 않는다. 주인 없는 줄은 운영이 세운 하모니뿐이다(`harmony.ts`).
 */
export const homesDir = (env: NodeJS.ProcessEnv = process.env): string =>
    (env.KERNEL_HOMES ?? "") === "" ? join(homedir(), ".os-playground", "homes") : (env.KERNEL_HOMES ?? "");

const storeName = (name: string): string => name.trim().replace(/[\s/\\:]+/g, "-") || "memory";

/** 관리 표시를 뺀 설정. 조직이 만드는 에이전트 정의는 운영이 관리하는 에이전트 정의(하모니)를 흉내 내지 못한다(`harmony.ts`) */
const withoutManagedMark = (draft: AgentConfig): AgentConfig =>
{
    if (!isManaged(draft))
    {
        return draft;
    }

    const metadata = Object.fromEntries(Object.entries(draft.metadata ?? {}).filter(([key]) => key !== MANAGED_KEY));
    const { metadata: _dropped, ...rest } = draft;

    return Object.keys(metadata).length === 0 ? rest : { ...rest, metadata };
};

/**
 * 사람이 에이전트 정의를 만든다. 만든 사람이 주인이다(2026-11-20). 관리 표시를 붙였으면 떼고 적는다. 창구는 그 전에 `definitionChange` 로 거절해 이유를 알린다.
 *
 * ⚠ 운영이 관리하는 에이전트 정의(하모니)는 이 길로 세우지 않는다(`harmony.ts` 의 `ensureHarmony`).
 * ⚠ 사람 없이 부르면 만들지 않고 던진다. 주인 없는 정의는 하모니뿐이어야 한다. 사람 없는 길(일정 · 웹훅 · 앱 이벤트 · 운영 스크립트)에는 정의를 만드는
 *    연산이 없어 이 호출은 커널의 잘못이다. 사람의 창구는 늘 사람으로 부른다.
 */
export const createAgent = async (draft: AgentConfig, config: KernelConfig, now: Date = new Date()): Promise<Agent> =>
{
    if (config.principal.kind !== "person" || config.principal.userId === "")
    {
        throw new Error("에이전트 정의는 사람만 만들어요(만든 사람이 주인이에요)");
    }

    await ensureTenant(config);

    return config.store.createAgent(config.tenantId, { id: randomUUID(), config: withoutManagedMark(draft), now: now.toISOString(), createdBy: config.principal.userId });
};

/**
 * 호출한 이가 다룰 수 있는 정의. 남의 정의는 없는 것이다(`canUseAgent`). 운영이 관리하는 정의(하모니)는 `managed` 로 거절하려고 남긴다(`withManaged`).
 */
const usableAgent = async (id: string, config: KernelConfig, withManaged: boolean = false): Promise<Agent | undefined> =>
{
    const current = await config.store.getAgent(config.tenantId, id);

    return current !== undefined && (canUseAgent(config.principal, current) || (withManaged && isManaged(current.config))) ? current : undefined;
};

/**
 * 정의를 고친다. 남의 정의는 없는 것이다(`undefined`, 2026-11-20). 보관한 정의는 `archived`, 운영이 관리하는 정의는 `managed`, 관리 표시를 붙이려 하면
 * `forged` 로 거절한다(도메인의 `definitionChange`).
 */
export const updateAgent = async (id: string, draft: AgentConfig, expectedVersion: number | undefined, config: KernelConfig, now: Date = new Date()): Promise<Agent | "conflict" | "archived" | "managed" | "forged" | undefined> =>
{
    const current = await usableAgent(id, config, true);

    if (current === undefined)
    {
        return undefined;
    }

    if (current.archived)
    {
        return "archived";
    }

    const change = definitionChange(current.config, draft);

    return change === "allowed" ? config.store.updateAgent(config.tenantId, id, draft, now.toISOString(), expectedVersion) : change;
};

/**
 * 정의를 보관한다. 없는 정의와 남의 정의는 `undefined` 고, 이미 보관한 정의는 그대로 돌려준다. 운영이 관리하는 정의(하모니)는 `managed` 로 거절한다
 */
export const archiveAgent = async (id: string, config: KernelConfig, now: Date = new Date()): Promise<Agent | "managed" | undefined> =>
{
    const current = await usableAgent(id, config, true);

    if (current === undefined)
    {
        return undefined;
    }

    if (isManaged(current.config))
    {
        return "managed";
    }

    return config.store.archiveAgent(config.tenantId, id, now.toISOString());
};

/** 사람이 부르면 그 사람이 만든 정의만, 사람 없이 부르면 조직의 정의 모두다 */
const ownerOf = (config: KernelConfig): string | undefined => (config.principal.kind === "person" ? config.principal.userId : undefined);

export const listAgents = async (config: KernelConfig): Promise<ReadonlyArray<Agent>> =>
    (config.principal.kind === "person" && config.principal.userId === "" ? [] : config.store.listAgents(config.tenantId, ownerOf(config)));

export const getAgent = async (id: string, config: KernelConfig): Promise<Agent | undefined> => usableAgent(id, config);

export const agentVersions = async (id: string, config: KernelConfig): Promise<ReadonlyArray<AgentVersion>> =>
    (await usableAgent(id, config) === undefined ? [] : config.store.listAgentVersions(config.tenantId, id));

/** 고용한 에이전트를 만들 때 사람이 선택하는 것. 화면의 「에이전트 고용하기」 폼의 칸이다 */
export interface DeploymentSpec
{
    readonly name: string;
    readonly agentVersion?: number;
    readonly initialMessage?: string;
    readonly budgetUsd?: number;
    /** 고용한 에이전트가 가리킬 환경. 내 환경만 고른다. 선택하지 않으면 만든 사람의 기본 환경이다(2026-11-19) */
    readonly environmentId?: string;
}

/** 고용한 에이전트가 가리킬 것. 내 정의(고정한 버전이 있을 수 있다)이거나 게시본의 한 버전이다(2026-11-23) */
export type HireSource =
    | { readonly agentId: string; readonly agentVersion?: number }
    | { readonly listingId: string; readonly agentVersion: number }
    | { readonly marketListingId: string; readonly agentVersion: number };

/** 사람이 부르면 그 사람의 번호. 사람 없이 부르거나 번호가 비었으면 `undefined` 다 */
export const hirerOf = (config: KernelConfig): string | undefined => (config.principal.kind === "person" && config.principal.userId !== "" ? config.principal.userId : undefined);

/**
 * 판정을 지난 고용의 몸. 메모리 저장소와 홈 폴더를 새로 세우고 고용한 에이전트를 DB 에 적은 뒤 그 컴퓨터를 세운다. 고용한 사람이 주인이다.
 * 이름이 비었거나 없거나 보관한 환경 · 남의 환경을 고르거나 사람 없이 부르면 `undefined` 다. `label` 은 메모리 저장소의 설명에 적을 정의의 이름이다.
 * ⚠ 무엇으로 고용할 수 있는지는 부르는 쪽이 먼저 본다(내 정의는 `hire`, 게시본은 `agent-listings.ts` 의 `hireListing`).
 */
export const seatInstance = async (source: HireSource, label: string, spec: Omit<DeploymentSpec, "agentVersion">, config: KernelConfig, now: Date): Promise<AgentInstance | undefined> =>
{
    const hirer = hirerOf(config);
    const environment = await chooseEnvironment(spec.environmentId, config);

    if (hirer === undefined || spec.name.trim() === "" || environment.kind !== "usable")
    {
        return undefined;
    }

    const id = randomUUID();
    const home = join(homesDir(), id);
    const memory = await config.store.createMemoryStore(config.tenantId, { id: randomUUID(), name: storeName(spec.name), description: `「${spec.name.trim()}」(${label})의 기억`, createdAt: now.toISOString() });

    // ⚠ 샌드박스 실행기면 서버의 디스크에 홈을 펼치지 않는다(`plantsOnServer`). 옛 홈은 경로로만 남는다
    if (plantsOnServer())
    {
        seedFolder(config.root, home, [`${MEMORY_DIR}/`]);
    }

    const hired = await config.store.hire(config.tenantId, {
        id,
        ...source,
        name: spec.name.trim(),
        home,
        memoryStoreId: memory.id,
        hiredAt: now.toISOString(),
        hiredBy: hirer,
        ...(environment.environment === undefined ? {} : { environmentId: environment.environment.id }),
        ...(spec.initialMessage === undefined || spec.initialMessage.trim() === "" ? {} : { initialMessage: spec.initialMessage.trim() }),
        ...(spec.budgetUsd === undefined ? {} : { budgetUsd: spec.budgetUsd }),
    });

    if (hired !== undefined)
    {
        // ⚠ 컴퓨터를 적지 못해도 고용은 선다. 세션을 열 때 다시 세운다(`startInstanceSession`)
        await startComputer(hired.id, config, { fresh: true, now }).catch((error: unknown) => console.error(`[kernel] 고용한 에이전트의 컴퓨터를 세우지 못했어요(${hired.id})`, error));
    }

    return hired;
};

/**
 * 고용한다(화면에서는 「에이전트 고용하기」). 고용한 사람이 주인이다(2026-11-20). 없거나 남의 것이거나 보관한 에이전트 정의 · 운영이 관리하는 에이전트 정의나
 * 없는 버전을 선택하거나, 없거나 보관한 환경을 선택하거나, 사람 없이 부르면 `undefined` 다.
 */
export const hire = async (agentId: string, spec: DeploymentSpec, config: KernelConfig, now: Date = new Date()): Promise<AgentInstance | undefined> =>
{
    const agent = hirerOf(config) === undefined ? undefined : await usableAgent(agentId, config);
    const pinned = spec.agentVersion === undefined ? undefined : await config.store.getAgentVersion(config.tenantId, agentId, spec.agentVersion);

    // ⚠ 운영이 관리하는 에이전트 정의(하모니)는 조직마다 내부 줄(agent_instance) 하나만 갖는다. 더 고용하지 않는다(`harmony.ts`)
    if (agent === undefined || agent.archived || isManaged(agent.config) || (spec.agentVersion !== undefined && pinned === undefined))
    {
        return undefined;
    }

    return seatInstance({ agentId, ...(spec.agentVersion === undefined ? {} : { agentVersion: spec.agentVersion }) }, agent.config.name, spec, config, now);
};

/** 사람이 부르면 그 사람이 고용한 에이전트만, 사람 없이 부르면 조직의 것 모두다(2026-11-20) */
export const listAgentInstances = async (config: KernelConfig, agentId?: string): Promise<ReadonlyArray<AgentInstance>> =>
    (config.principal.kind === "person" && config.principal.userId === "" ? [] : config.store.listAgentInstances(config.tenantId, agentId, ownerOf(config)));

/**
 * 조직의 고용한 에이전트의 이름(번호 → 이름). 팀원 · 코디네이터 · 버전을 쓴 이처럼 남이 고용한 에이전트도 이름으로 서는 자리가 쓴다.
 * 이름 밖의 칸(상태 · 환경 · 도구 권한 · 메모리)은 싣지 않는다(2026-11-20).
 */
export const agentInstanceNames = async (config: KernelConfig): Promise<Readonly<Record<string, string>>> =>
    Object.fromEntries((await config.store.listAgentInstances(config.tenantId)).map((instance) => [instance.id, instance.name]));

/** 고용한 사람만 본다. 남이 고용한 에이전트(하모니의 내부 줄도)는 없는 것이다(2026-11-20) */
export const getAgentInstance = async (id: string, config: KernelConfig): Promise<AgentInstance | undefined> =>
{
    const instance = await config.store.getAgentInstance(config.tenantId, id);

    return instance !== undefined && ownsInstance(config.principal, instance) ? instance : undefined;
};

export interface InstanceMemory
{
    readonly store: Pick<MemoryStore, "id" | "name" | "description">;
    /**
     * 메모리 파일마다 자리(`agent`: 그 고용한 에이전트의 에이전트 공간, `dm`: 호출한 사람과 그 고용한 에이전트의 DM 공간)와 공간 안의 경로(`memory/…`)를 든다. 호출하는 사람이
     * 드라이브에서 읽을 수 있는 자리만 싣는다
     */
    readonly memories: ReadonlyArray<{ readonly scope: string; readonly path: string; readonly content: string; readonly updatedAt: string }>;
    readonly versions: ReadonlyArray<{ readonly scope: string; readonly path: string; readonly operation: string; readonly actor: string; readonly createdAt: string }>;
}

/** 버전을 쓴 이의 글. 세션은 세션 번호, 사람은 사람 번호, 앱은 `app:<앱 번호>` 다 */
const actorLabel = (author: FileAuthor): string =>
{
    switch (author.type)
    {
        case "session_actor":
            return author.sessionId;
        case "user_actor":
            return author.userId;
        case "app_actor":
            return `app:${author.appId}`;
        case "compiler_actor":
            return `compiler:${author.captureId}`;
        case "system_actor":
            return "system";
    }
};

/** 자리 하나의 메모리 파일과 그 버전. 읽을 수 없는 자리는 비어 있다 */
const memoryAt = async (scope: string, space: SpaceScope, by: DriveCaller, config: KernelConfig): Promise<Pick<InstanceMemory, "memories" | "versions">> =>
{
    const entries = ((await listSpace(space, by, config)) ?? []).filter((entry) => entry.shared === undefined && isMemoryPath(entry.path));
    const files = await Promise.all(entries.map(async (entry) =>
    {
        const [read, history] = await Promise.all([readDriveFile(space, entry.path, by, config), driveFileHistory(space, entry.path, by, config)]);

        return { entry, content: read?.content ?? "", history: history ?? [] };
    }));

    return {
        memories: files.map(({ entry, content }) => ({ scope, path: entry.path, content, updatedAt: entry.updatedAt })),
        versions: files.flatMap(({ history }) => history.map((version) => ({ scope, path: version.path, operation: version.operation, actor: actorLabel(version.author), createdAt: version.createdAt }))),
    };
};

/**
 * 인스턴스의 메모리와 그 버전. 사이드 패널이 보인다. 그 고용한 에이전트의 에이전트 공간 `memory/` 와, 사람이 호출하면 그 사람과의 DM 공간 `memory/` 를 싣는다.
 *
 * ⚠ 읽기는 호출한 이의 자격으로 드라이브 API 를 지난다. 그래서 조직 소유자도 남의 DM 공간은 보지 못한다.
 */
export const instanceMemory = async (id: string, config: KernelConfig): Promise<InstanceMemory | undefined> =>
{
    const instance = await getAgentInstance(id, config);
    const store = instance === undefined ? undefined : await config.store.getMemoryStore(config.tenantId, instance.memoryStoreId);

    if (instance === undefined || store === undefined)
    {
        return undefined;
    }

    await moveOldMemory(instance.id, config).catch(loggedAs(`옛 기억을 옮기지 못했어요(${instance.id})`, 0));

    // ⚠ 사람 없이 호출하면(시스템) 드라이브의 판정을 받을 자격이 없어 메모리를 싣지 않는다
    const principal = config.principal;
    const by: DriveCaller | undefined = principal.kind === "person" ? { type: "user_actor", userId: principal.userId } : undefined;
    const read = by === undefined || principal.kind !== "person"
        ? []
        : await Promise.all([memoryAt("agent", { kind: "agent", instanceId: instance.id }, by, config), memoryAt("dm", { kind: "dm", instanceId: instance.id, userId: principal.userId }, by, config)]);

    return {
        store: { id: store.id, name: store.name, ...(store.description === undefined ? {} : { description: store.description }) },
        memories: read.flatMap((each) => each.memories),
        versions: read.flatMap((each) => each.versions),
    };
};

/**
 * 고용한 에이전트의 에이전트 정의와 도구 권한을 Agent SDK 의 선택으로 옮긴다.
 *
 * - 시스템 프롬프트: 클로드 코드의 기본 프롬프트 뒤에 에이전트 정의의 프롬프트와, 규칙(「## 규칙」, `project-rules.ts`) · 메모리(안내와, 채널 밖의 대화면 자리마다의
 *   메모리, `memory-context.ts`)를 덧붙인다. 규칙과 메모리는 부르는 쪽이 `memory` 한 글로 이어 넘긴다(`withRules`).
 * - 도구 권한: 고용한 에이전트가 기본 제공 도구와 앱 도구마다 정한 값(도메인의 `deploymentToolGates`)이다. 늘 허용은 `allowedTools`, 끄기는 `disallowedTools`,
 *   늘 묻기는 PreToolUse 훅이 「묻기」로 돌려보낸다(`alwaysAsk`). 자동은 그대로 두어 클로드 코드의 권한 방식(「자동」이면 분류기)이 정한다.
 *   사람이 없는 턴(`presence: "unattended"`, 말한 사람이 없는 말로 시작한 턴)은 늘 묻기를 늘 허용으로 싣는다(2026-11-18, 2026-11-19 에 넓혔다).
 *   에이전트 정의가 끈 기본 제공 도구는 늘 막는다. 조직의 상한은 `app-turn.ts` 가 따로 싣고, 클로드 코드가 막기 > 묻기 > 허용 차례로 더 좁은 쪽을 남긴다.
 * - 훅: 세션 설정의 `hooks` 로 넘긴다.
 * - 메모리: 클로드 코드의 자동 메모리를 끈다(`autoMemory: false`, SDK 설정의 `autoMemoryEnabled`). 메모리는 서버가 조합해 넣고 메모리 도구로 고친다.
 *
 * ⚠ **에이전트 정의는 MCP 서버도 스킬 필터도 만들지 않는다**(2026-11-18, `docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md`).
 *    서버와 스킬은 에이전트 정의의 앱 가운데 조직에 설치한 것이 싣는다(`seat-load.ts` · `app-turn.ts` · `app-bundles.ts` 의 `skillPlugins`). 실린 앱의 스킬만 플러그인으로
 *    지으므로 스킬도 실린 앱의 것뿐이다. 그 자리에서 끈 스킬은 `toggles.ts` 의 `withoutOffSkills` 가 필터로 뺀다.
 * ⚠ 모델 · 노력 · 권한 방식은 에이전트 정의가 기본값을 주고, 사람이 입력칸에서 선택한 것이 이긴다(`NewSession` 이 에이전트 정의의 값으로 채운다).
 */
export interface DefinitionOptions
{
    readonly appendSystemPrompt: string;
    readonly allowedTools: ReadonlyArray<string>;
    readonly disallowedTools: ReadonlyArray<string>;
    /** 늘 묻는 도구. 이름 그대로이거나, `__` 로 끝나면 그 이름으로 시작하는 도구 모두다 */
    readonly alwaysAsk: ReadonlyArray<string>;
    readonly hooks: Readonly<Record<string, Array<{ hooks: Array<{ type: "command"; command: string }> }>>>;
    /** 클로드 코드의 자동 메모리를 쓰는가. 고용한 에이전트의 세션은 늘 끈다(2026-11-06) */
    readonly autoMemory: false;
    /** SDK 의 스킬 필터. 그 자리에서 끈 스킬이 실렸을 때만 있다(`toggles.ts` 의 `withoutOffSkills`) */
    readonly skills?: ReadonlyArray<string>;
}

/** 고용한 에이전트가 정한 도구 권한과 이 턴에 실린 앱(번호와 그 앱의 도구 이름), 그 턴에 답할 사람이 있는지(없으면 늘 묻기를 허용으로 싣는다) */
export interface DeploymentTools
{
    readonly permissions?: DeploymentToolPermissions;
    readonly apps?: ReadonlyArray<{ readonly id: string; readonly tools: ReadonlyArray<string> }>;
    readonly presence?: TurnPresence;
}

/**
 * 에이전트 정의의 명령 훅을 창의 서버에서 실행해도 되는가. 기본은 끈다.
 *
 * ⚠ **명령 훅은 창의 서버 프로세스에서 서버의 권한과 환경 변수(DB · 키)로 실행된다.** 에이전트 정의는 조직의 구성원 누구나 쓰므로, 켜 두면
 *    구성원 한 사람이 서버와 다른 조직을 함께 뚫는다. 조직마다 격리한 컴퓨터가 서기 전에는 혼자 쓰는 로컬에서만 `KERNEL_COMMAND_HOOKS=on` 으로 켠다.
 */
export const commandHooksAllowed = (env: NodeJS.ProcessEnv = process.env): boolean => env.KERNEL_COMMAND_HOOKS === "on";

/**
 * 이 고용한 에이전트의 턴에 명령 훅을 싣는가. 서버가 명령 훅을 켰고(`commandHooksAllowed`) 내 정의로 고용한 것일 때만이다.
 *
 * ⚠ 게시본(조직 공유 · 마켓)으로 고용한 에이전트(2026-11-23)는 켠 설정에서도 싣지 않는다. 게시한 사람이 적은 명령이 받은 사람의 컴퓨터와 비밀로 돌면 안 된다.
 */
export const runsCommandHooks = (instance: Pick<AgentInstance, "listingId" | "marketListingId">, env: NodeJS.ProcessEnv = process.env): boolean =>
    commandHooksAllowed(env) && instance.listingId === undefined && instance.marketListingId === undefined;

/** `memory` 는 시스템 프롬프트에 붙일 메모리의 글(`memoryPrompt`)이다. 고용한 에이전트의 도구 권한을 주지 않으면 모두 자동이다 */
export const definitionOptions = (definition: AgentConfig, memory?: string, tools: DeploymentTools = {}, allowHooks: boolean = commandHooksAllowed()): DefinitionOptions =>
{
    const gates = deploymentToolGates(definition, tools.permissions ?? {}, tools.apps ?? [], tools.presence);

    return {
        appendSystemPrompt: [definition.system ?? "", memory ?? ""].filter((part) => part.trim() !== "").join("\n\n"),
        allowedTools: gates.allowed,
        disallowedTools: gates.disallowed,
        alwaysAsk: gates.ask,
        autoMemory: false,
        hooks: (allowHooks ? definition.hooks : []).reduce<Record<string, Array<{ hooks: Array<{ type: "command"; command: string }> }>>>((all, hook) => ({ ...all, [hook.event]: [...(all[hook.event] ?? []), { hooks: [{ type: "command", command: hook.command }] }] }), {}),
    };
};

/** 늘 묻는 도구인지. 이름이 같거나, `__` 로 끝나는 줄이면 그 이름으로 시작하는지 본다 */
export const mustAsk = (alwaysAsk: ReadonlyArray<string>, toolName: string): boolean =>
    alwaysAsk.some((rule) => (rule.endsWith("__") ? toolName.startsWith(rule) : toolName === rule));
