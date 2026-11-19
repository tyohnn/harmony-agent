import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

import { BUILTIN_TOOLS, definitionChange, isManaged, isMemoryPath, MANAGED_KEY, mcpChoice, MEMORY_DIR, skillFilter, toolChoice, validSchedule, type Agent, type AgentConfig, type AgentVersion, type DroppedSkill, type FileAuthor, type HookTarget, type Instance, type MemoryStore, type SpaceScope, type ToolChoice } from "@os-playground/agents";

import { startComputer } from "./computers";
import { ensureTenant, type KernelConfig } from "./config";
import { driveFileHistory, listSpace, readDriveFile, type DriveCaller } from "./drive";
import { chooseEnvironment } from "./environments";
import { moveOldMemory } from "./memory-move";
import { controlsAgent } from "./project-control";
import { plantsOnServer, seedFolder } from "./workspace";
import { loggedAs } from "./failure";

/**
 * 정의와 인스턴스. 정의를 만들고 고치면 버전이 쌓이고, 고용하면 인스턴스가 선다(5단계).
 *
 * ⚠ **인스턴스는 정의 하나에 자기 홈 폴더와 메모리 저장소를 붙인 것이다.** 같은 정의를 둘 고용하면 홈도 저장소도 둘이다.
 *    Managed Agents 가 에이전트 설정 하나에 메모리 저장소를 사람마다 따로 붙이는 방식과 같다.
 * ⚠ **홈 폴더는 저장소 밖, 사람의 홈 아래에 둔다**(`~/.os-playground/homes/<번호>`). 임시 폴더는 다시 켜면 비고, 저장소 안은
 *    에이전트가 이 저장소의 CLAUDE.md 를 읽는다(`workspace.ts`). 처음 고용할 때 본보기 저장소를 펼친다.
 * ⚠ **배포는 환경을 가리키고, 고용할 때 그 배포의 컴퓨터가 환경의 설정으로 선다**(`computers.ts`). 환경을 선택하지 않으면 조직의 기본 환경이다.
 *    보관한 환경으로는 고용하지 않는다.
 * ⚠ **보관한 정의는 읽기만 한다**(Managed Agents 의 에이전트 보관과 같다, 2026-11-08). 고치지 못하고, 새 배포를 고용하지 못하며, 그 정의의 배포는 새 세션을 열지 못한다
 *    (`turns.ts` 의 `instanceOptions`). 이미 실행되는 세션은 끝까지 간다. **보관이 배포의 상태를 바꾸지는 않는다**: 배포를 보관하는 것은 끝이라 되돌릴 수 없고
 *    일시 중지는 사람이 건 것으로 읽히기 때문이다. 대신 일정이 실행한 실행이 `agent_archived_error` 로 실패하고, 일정이 실행한 실패는 배포를 스스로 멈춘다
 *    (`pausesOn`). 지금 실행 · 웹훅은 실패한 실행으로만 남는다. 배포 화면은 그대로 열린다.
 * ⚠ **메모리는 드라이브 공간의 `memory/` 폴더다(2026-11-06).** 배포의 메모리는 그 배포의 에이전트 공간에 있고, DM 에서 배운 것은 그 DM 공간에 있다.
 *    홈에 펼치지 않고 클로드 코드의 자동 메모리도 끈다. 턴 앞에 커널이 자리마다의 MEMORY.md 와 목록을 시스템 프롬프트나 브리핑에 넣고
 *    (`memory-context.ts`), 에이전트는 메모리 도구로 고친다(`system-tools/memory.ts`). 고용할 때 서는 옛 메모리 저장소는 표의 참조 때문에 남는다.
 * ⚠ 배포의 메모리를 들여다보는 사람은 드라이브의 판정 그대로 본다. 에이전트 공간은 조직의 사람 모두, DM 공간은 그 사람 자신만이다.
 */
export const homesDir = (env: NodeJS.ProcessEnv = process.env): string =>
    (env.KERNEL_HOMES ?? "") === "" ? join(homedir(), ".os-playground", "homes") : (env.KERNEL_HOMES ?? "");

const storeName = (name: string): string => name.trim().replace(/[\s/\\:]+/g, "-") || "memory";

/** 관리 표시를 뺀 설정. 조직이 만드는 정의는 운영이 관리하는 정의(하모니)를 흉내 내지 못한다(`harmony.ts`) */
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
 * 조직이 정의를 만든다. 관리 표시를 붙였으면 떼고 적는다. 창구는 그 전에 `definitionChange` 로 거절해 이유를 알린다.
 *
 * ⚠ 운영이 관리하는 정의(하모니)는 이 길로 세우지 않는다(`harmony.ts` 의 `ensureHarmony`).
 */
export const createAgent = async (draft: AgentConfig, config: KernelConfig, now: Date = new Date()): Promise<Agent> =>
{
    await ensureTenant(config);

    return config.store.createAgent(config.tenantId, { id: randomUUID(), config: withoutManagedMark(draft), now: now.toISOString() });
};

/**
 * 정의를 고친다. 보관한 정의는 `archived`, 운영이 관리하는 정의는 `managed`, 관리 표시를 붙이려 하면 `forged` 로 거절한다(도메인의 `definitionChange`).
 * 다른 사람이 만든 프로젝트의 코디네이터가 쓰는 정의는 `view-only` 다(`controlsAgent`, 보안 리뷰 2026-11-18).
 */
export const updateAgent = async (id: string, draft: AgentConfig, expectedVersion: number | undefined, config: KernelConfig, now: Date = new Date()): Promise<Agent | "conflict" | "archived" | "managed" | "forged" | "view-only" | undefined> =>
{
    const current = await config.store.getAgent(config.tenantId, id);

    if (current === undefined)
    {
        return undefined;
    }

    if (current.archived)
    {
        return "archived";
    }

    if (!await controlsAgent(id, config))
    {
        return "view-only";
    }

    const change = definitionChange(current.config, draft);

    return change === "allowed" ? config.store.updateAgent(config.tenantId, id, draft, now.toISOString(), expectedVersion) : change;
};

/**
 * 정의를 보관한다. 없는 정의면 `undefined` 고, 이미 보관한 정의는 그대로 돌려준다. 운영이 관리하는 정의(하모니)는 `managed` 로, 다른 사람이 만든
 * 프로젝트의 코디네이터가 쓰는 정의는 `view-only` 로 거절한다(`controlsAgent`, 보관하면 그 프로젝트가 멈춘다)
 */
export const archiveAgent = async (id: string, config: KernelConfig, now: Date = new Date()): Promise<Agent | "managed" | "view-only" | undefined> =>
{
    const current = await config.store.getAgent(config.tenantId, id);

    if (current !== undefined && isManaged(current.config))
    {
        return "managed";
    }

    if (current !== undefined && !current.archived && !await controlsAgent(id, config))
    {
        return "view-only";
    }

    return config.store.archiveAgent(config.tenantId, id, now.toISOString());
};

export const listAgents = async (config: KernelConfig): Promise<ReadonlyArray<Agent>> => config.store.listAgents(config.tenantId);

export const getAgent = async (id: string, config: KernelConfig): Promise<Agent | undefined> => config.store.getAgent(config.tenantId, id);

export const agentVersions = async (id: string, config: KernelConfig): Promise<ReadonlyArray<AgentVersion>> => config.store.listAgentVersions(config.tenantId, id);

/** 배포를 만들 때 사람이 선택하는 것. 화면의 「배포 만들기」 폼의 칸이다 */
export interface DeploymentSpec
{
    readonly name: string;
    readonly agentVersion?: number;
    readonly initialMessage?: string;
    readonly budgetUsd?: number;
    readonly schedule?: Instance["schedule"];
    /** 웹훅이 오면 새 세션을 열지(기본), 마지막 세션에 이어 말할지 */
    readonly hookTarget?: HookTarget;
    /** 배포가 가리킬 환경. 선택하지 않으면 조직의 기본 환경이다 */
    readonly environmentId?: string;
}

/**
 * 고용한다(화면에서는 「배포 만들기」). 메모리 저장소와 홈 폴더를 새로 세우고 인스턴스를 DB 에 적은 뒤 그 배포의 컴퓨터를 세운다.
 * 없거나 보관한 정의 · 운영이 관리하는 정의나 없는 버전을 선택하거나, 일정(cron · 시간대)을 읽지 못하거나, 없거나 보관한 환경을 선택하면 `undefined` 다.
 */
export const hire = async (agentId: string, spec: DeploymentSpec, config: KernelConfig, now: Date = new Date()): Promise<Instance | undefined> =>
{
    const agent = await config.store.getAgent(config.tenantId, agentId);
    const pinned = spec.agentVersion === undefined ? undefined : await config.store.getAgentVersion(config.tenantId, agentId, spec.agentVersion);
    const environment = await chooseEnvironment(spec.environmentId, config);

    // ⚠ 운영이 관리하는 정의(하모니)는 조직마다 배포 하나다. 더 고용하지 않는다(`harmony.ts`)
    if (agent === undefined || agent.archived || isManaged(agent.config) || spec.name.trim() === "" || (spec.agentVersion !== undefined && pinned === undefined) || (spec.schedule !== undefined && !validSchedule(spec.schedule)) || environment.kind !== "usable")
    {
        return undefined;
    }

    const id = randomUUID();
    const home = join(homesDir(), id);
    const memory = await config.store.createMemoryStore(config.tenantId, { id: randomUUID(), name: storeName(spec.name), description: `「${spec.name.trim()}」(${agent.config.name})의 기억`, createdAt: now.toISOString() });

    // ⚠ 샌드박스 실행기면 서버의 디스크에 홈을 펼치지 않는다(`plantsOnServer`). 옛 홈은 경로로만 남는다
    if (plantsOnServer())
    {
        seedFolder(config.root, home, [`${MEMORY_DIR}/`]);
    }

    const hired = await config.store.hire(config.tenantId, {
        id,
        agentId,
        name: spec.name.trim(),
        home,
        memoryStoreId: memory.id,
        hiredAt: now.toISOString(),
        environmentId: environment.environment.id,
        ...(spec.agentVersion === undefined ? {} : { agentVersion: spec.agentVersion }),
        ...(spec.initialMessage === undefined || spec.initialMessage.trim() === "" ? {} : { initialMessage: spec.initialMessage.trim() }),
        ...(spec.budgetUsd === undefined ? {} : { budgetUsd: spec.budgetUsd }),
        ...(spec.schedule === undefined ? {} : { schedule: spec.schedule }),
        ...(spec.hookTarget === undefined ? {} : { hookTarget: spec.hookTarget }),
    });

    if (hired !== undefined)
    {
        // ⚠ 컴퓨터를 적지 못해도 고용은 선다. 세션을 열 때 다시 세운다(`startInstanceSession`)
        await startComputer(hired.id, config, { fresh: true, now }).catch((error: unknown) => console.error(`[kernel] 배포의 컴퓨터를 세우지 못했어요(${hired.id})`, error));
    }

    return hired;
};

export const listInstances = async (config: KernelConfig, agentId?: string): Promise<ReadonlyArray<Instance>> => config.store.listInstances(config.tenantId, agentId);

export const getInstance = async (id: string, config: KernelConfig): Promise<Instance | undefined> => config.store.getInstance(config.tenantId, id);

export interface InstanceMemory
{
    readonly store: Pick<MemoryStore, "id" | "name" | "description">;
    /**
     * 메모리 파일마다 자리(`agent`: 그 배포의 에이전트 공간, `dm`: 호출한 사람과 그 배포의 DM 공간)와 공간 안의 경로(`memory/…`)를 든다. 호출하는 사람이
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
 * 인스턴스의 메모리와 그 버전. 사이드 패널이 보인다. 그 배포의 에이전트 공간 `memory/` 와, 사람이 호출하면 그 사람과의 DM 공간 `memory/` 를 싣는다.
 *
 * ⚠ 읽기는 호출한 이의 자격으로 드라이브 API 를 지난다. 그래서 조직 소유자도 남의 DM 공간은 보지 못한다.
 */
export const instanceMemory = async (id: string, config: KernelConfig): Promise<InstanceMemory | undefined> =>
{
    const instance = await getInstance(id, config);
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
 * 정의의 버전을 Agent SDK 의 선택으로 옮긴다.
 *
 * - 시스템 프롬프트: 클로드 코드의 기본 프롬프트 뒤에 정의의 프롬프트와, 규칙(「## 규칙」, `project-rules.ts`) · 메모리(안내와, 채널 밖의 대화면 자리마다의
 *   메모리, `memory-context.ts`)를 덧붙인다. 규칙과 메모리는 부르는 쪽이 `memory` 한 글로 이어 넘긴다(`withRules`).
 * - 기본 제공 도구(`agent_toolset_20260401`): Managed Agents 의 이름을 클로드 코드의 도구로 옮긴다(bash → Bash 등).
 *   늘 허용은 `allowedTools`, 끄기는 `disallowedTools`, 늘 묻기는 PreToolUse 훅이 「묻기」로 돌려보낸다(`alwaysAsk`).
 *   자동은 그대로 두어 클로드 코드의 권한 방식(「자동」이면 분류기)이 정한다. 묶음을 뺐으면 여섯을 모두 끈다.
 * - MCP(`mcp_toolset`): 서버 하나의 도구 묶음은 `mcp__<서버>` 로, 도구 하나는 `mcp__<서버>__<도구>` 로 옮긴다. 서버는 HTTP 로 붙는다.
 * - 훅: 세션 설정의 `hooks` 로 넘긴다.
 * - 메모리: 클로드 코드의 자동 메모리를 끈다(`autoMemory: false`, SDK 설정의 `autoMemoryEnabled`). 메모리는 서버가 조합해 넣고 메모리 도구로 고친다.
 *
 * - 스킬: 정의가 적은 스킬을 SDK 의 스킬 필터(`skills`)로 넘긴다(도메인의 `skillFilter`). `custom` 은 이 턴에 플러그인으로 실린 설치한 앱의
 *   스킬(`loadedSkills`, `app-bundles.ts` 의 `skillPlugins`)에 있을 때만 넘기고, 없으면 `droppedSkills` 로 돌려준다.
 *
 * ⚠ 모델 · 노력 · 권한 방식은 정의가 기본값을 주고, 사람이 입력칸에서 선택한 것이 이긴다(`NewSession` 이 정의의 값으로 채운다).
 * ⚠ **정의에 스킬이 없으면 필터를 두지 않는다.** 설치한 앱의 스킬이 모두 실리던 지금의 동작을 그대로 둔다. 하나라도 적었으면 적은 것만 모델에
 *    보이고, 작업 폴더의 스킬과 클로드 코드가 스스로 찾은 스킬도 가려진다. 필터는 가리기만 하므로 파일은 셸로 읽을 수 있다.
 * ⚠ 실물 녹화로는 아직 재지 않았다. SDK 의 타입 설명(`Options.skills`)을 근거로 지었다.
 */
export interface DefinitionOptions
{
    readonly appendSystemPrompt: string;
    readonly allowedTools: ReadonlyArray<string>;
    readonly disallowedTools: ReadonlyArray<string>;
    /** 늘 묻는 도구. 이름 그대로이거나, `__` 로 끝나면 그 이름으로 시작하는 도구 모두다 */
    readonly alwaysAsk: ReadonlyArray<string>;
    readonly mcpServers: Readonly<Record<string, { type: "http"; url: string }>>;
    readonly hooks: Readonly<Record<string, Array<{ hooks: Array<{ type: "command"; command: string }> }>>>;
    /** 클로드 코드의 자동 메모리를 쓰는가. 배포의 세션은 늘 끈다(2026-11-06) */
    readonly autoMemory: false;
    /** SDK 의 스킬 필터. 정의가 스킬을 적었을 때만 있고, 모두 버려졌으면 빈 목록이다 */
    readonly skills?: ReadonlyArray<string>;
    /** 정의가 적었지만 넘기지 않은 스킬. 하나라도 있을 때만 있다 */
    readonly droppedSkills?: ReadonlyArray<DroppedSkill>;
}

interface Placed
{
    readonly allowed: Array<string>;
    readonly disallowed: Array<string>;
    readonly ask: Array<string>;
}

const place = (into: Placed, name: string, choice: ToolChoice): void =>
{
    switch (choice)
    {
        case "always_allow":
            into.allowed.push(name);
            break;
        case "off":
            into.disallowed.push(name);
            break;
        case "always_ask":
            into.ask.push(name);
            break;
        case "auto":
            break;
    }
};

/**
 * 정의의 명령 훅을 창의 서버에서 실행해도 되는가. 기본은 끈다.
 *
 * ⚠ **명령 훅은 창의 서버 프로세스에서 서버의 권한과 환경 변수(DB · 키)로 실행된다.** 정의는 조직의 구성원 누구나 쓰므로, 켜 두면
 *    구성원 한 사람이 서버와 다른 조직을 함께 뚫는다. 조직마다 격리한 컴퓨터가 서기 전에는 혼자 쓰는 로컬에서만 `KERNEL_COMMAND_HOOKS=on` 으로 켠다.
 */
export const commandHooksAllowed = (env: NodeJS.ProcessEnv = process.env): boolean => env.KERNEL_COMMAND_HOOKS === "on";

/**
 * `memory` 는 시스템 프롬프트에 붙일 메모리의 글(`memoryPrompt`)이다. `loadedSkills` 는 이 턴에 플러그인으로 실린 설치한 앱의 스킬 이름
 * (`<앱 번호>:<스킬 이름>`)이다. 주지 않으면 실린 것이 없다고 본다
 */
export const definitionOptions = (definition: AgentConfig, memory?: string, loadedSkills: ReadonlyArray<string> = [], allowHooks: boolean = commandHooksAllowed()): DefinitionOptions =>
{
    const placed: Placed = { allowed: [], disallowed: [], ask: [] };
    const skills = skillFilter(definition.skills, loadedSkills);

    for (const tool of BUILTIN_TOOLS)
    {
        place(placed, tool.sdk, toolChoice(definition, tool.name));
    }

    for (const toolset of definition.tools)
    {
        if (toolset.type !== "mcp_toolset")
        {
            continue;
        }

        const prefix = `mcp__${toolset.mcp_server_name}`;
        const whole = mcpChoice(definition, toolset.mcp_server_name);

        place(placed, whole === "always_ask" ? `${prefix}__` : prefix, whole);

        for (const config of toolset.configs ?? [])
        {
            place(placed, `${prefix}__${config.name}`, config.enabled === false ? "off" : (config.permission_policy?.type ?? whole));
        }
    }

    return {
        appendSystemPrompt: [definition.system ?? "", memory ?? ""].filter((part) => part.trim() !== "").join("\n\n"),
        allowedTools: placed.allowed,
        disallowedTools: placed.disallowed,
        alwaysAsk: placed.ask,
        mcpServers: Object.fromEntries(definition.mcp_servers.map((server) => [server.name, { type: "http" as const, url: server.url }])),
        autoMemory: false,
        ...(skills.skills === undefined ? {} : { skills: skills.skills }),
        ...(skills.dropped.length === 0 ? {} : { droppedSkills: skills.dropped }),
        hooks: (allowHooks ? definition.hooks : []).reduce<Record<string, Array<{ hooks: Array<{ type: "command"; command: string }> }>>>((all, hook) => ({ ...all, [hook.event]: [...(all[hook.event] ?? []), { hooks: [{ type: "command", command: hook.command }] }] }), {}),
    };
};

/** 늘 묻는 도구인지. 이름이 같거나, `__` 로 끝나는 줄이면 그 이름으로 시작하는지 본다 */
export const mustAsk = (alwaysAsk: ReadonlyArray<string>, toolName: string): boolean =>
    alwaysAsk.some((rule) => (rule.endsWith("__") ? toolName.startsWith(rule) : toolName === rule));
