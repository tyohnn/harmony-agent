import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

import { BUILTIN_TOOLS, fitsMemory, mcpChoice, MEMORY_DIR, memoryNote, toolChoice, validMemoryPath, validSchedule, type Agent, type AgentConfig, type AgentVersion, type HookTarget, type Instance, type MemoryActor, type MemoryStore, type ToolChoice } from "@os-playground/agents";

import { startComputer } from "./computers";
import { ensureTenant, readConfig, type KernelConfig } from "./config";
import { chooseEnvironment } from "./environments";
import { seedFolder } from "./workspace";

/**
 * 정의와 인스턴스. 정의를 만들고 고치면 버전이 쌓이고, 고용하면 인스턴스가 선다(5단계).
 *
 * ⚠ **인스턴스는 정의 하나에 자기 홈 폴더와 메모리 저장소를 붙인 것이다.** 같은 정의를 둘 고용하면 홈도 저장소도 둘이다.
 *    Managed Agents 가 에이전트 설정 하나에 메모리 저장소를 사람마다 따로 붙이는 방식과 같다.
 * ⚠ **홈 폴더는 저장소 밖, 사람의 홈 아래에 둔다**(`~/.os-playground/homes/<번호>`). 임시 폴더는 다시 켜면 비고, 저장소 안은
 *    에이전트가 이 저장소의 CLAUDE.md 를 읽는다(`workspace.ts`). 처음 고용할 때 본보기 저장소를 펼친다.
 * ⚠ **배포는 환경을 가리키고, 고용할 때 그 배포의 컴퓨터가 환경의 설정으로 선다**(`computers.ts`). 환경을 고르지 않으면 조직의 기본 환경이다.
 *    보관한 환경으로는 고용하지 않는다.
 * ⚠ **메모리는 차례마다 맞춘다.** 차례를 시작할 때 저장소의 메모리를 홈의 `.memory/<저장소 이름>/` 에 펼치고(어긋나면 저장소가
 *    이긴다), 차례가 끝나면 그 폴더에서 바뀐 파일을 그 세션이 쓴 판으로 저장소에 적는다. Managed Agents 의 자체 호스팅
 *    샌드박스가 저장소를 내려받아 맞추는 방식과 같다. 100KB 를 넘는 파일과 쓸 수 없는 경로는 건너뛴다.
 */
export const homesDir = (env: NodeJS.ProcessEnv = process.env): string =>
    (env.KERNEL_HOMES ?? "") === "" ? join(homedir(), ".os-playground", "homes") : (env.KERNEL_HOMES ?? "");

const storeName = (name: string): string => name.trim().replace(/[\s/\\:]+/g, "-") || "memory";

export const memoryDirOf = (home: string, store: Pick<MemoryStore, "name">): string => join(home, MEMORY_DIR, store.name);

export const createAgent = async (draft: AgentConfig, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<Agent> =>
{
    await ensureTenant(config);

    return config.store.createAgent(config.tenantId, { id: randomUUID(), config: draft, now: now.toISOString() });
};

export const updateAgent = async (id: string, draft: AgentConfig, expectedVersion: number | undefined, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<Agent | "conflict" | undefined> =>
    config.store.updateAgent(config.tenantId, id, draft, now.toISOString(), expectedVersion);

export const listAgents = async (config: KernelConfig = readConfig()): Promise<ReadonlyArray<Agent>> => config.store.listAgents(config.tenantId);

export const getAgent = async (id: string, config: KernelConfig = readConfig()): Promise<Agent | undefined> => config.store.getAgent(config.tenantId, id);

export const agentVersions = async (id: string, config: KernelConfig = readConfig()): Promise<ReadonlyArray<AgentVersion>> => config.store.listAgentVersions(config.tenantId, id);

/** 배포를 만들 때 사람이 고르는 것. 화면의 「배포 만들기」 폼의 칸이다 */
export interface DeploymentSpec
{
    readonly name: string;
    readonly agentVersion?: number;
    readonly initialMessage?: string;
    readonly budgetUsd?: number;
    readonly schedule?: Instance["schedule"];
    /** 웹훅이 오면 새 세션을 열지(기본), 마지막 세션에 이어 말할지 */
    readonly hookTarget?: HookTarget;
    /** 배포가 가리킬 환경. 고르지 않으면 조직의 기본 환경이다 */
    readonly environmentId?: string;
}

/**
 * 고용한다(화면에서는 「배포 만들기」). 메모리 저장소와 홈 폴더를 새로 세우고 인스턴스를 장부에 적은 뒤 그 배포의 컴퓨터를 세운다.
 * 없는 정의나 없는 버전을 고르거나, 일정(cron · 시간대)을 읽지 못하거나, 없거나 보관한 환경을 고르면 `undefined` 다.
 */
export const hire = async (agentId: string, spec: DeploymentSpec, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<Instance | undefined> =>
{
    const agent = await config.store.getAgent(config.tenantId, agentId);
    const pinned = spec.agentVersion === undefined ? undefined : await config.store.getAgentVersion(config.tenantId, agentId, spec.agentVersion);
    const environment = await chooseEnvironment(spec.environmentId, config);

    if (agent === undefined || spec.name.trim() === "" || (spec.agentVersion !== undefined && pinned === undefined) || (spec.schedule !== undefined && !validSchedule(spec.schedule)) || environment.kind !== "usable")
    {
        return undefined;
    }

    const id = randomUUID();
    const home = join(homesDir(), id);
    const memory = await config.store.createMemoryStore(config.tenantId, { id: randomUUID(), name: storeName(spec.name), description: `「${spec.name.trim()}」(${agent.config.name})의 기억`, createdAt: now.toISOString() });

    seedFolder(config.root, home, [`${MEMORY_DIR}/`]);
    mkdirSync(memoryDirOf(home, memory), { recursive: true });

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

export const listInstances = async (config: KernelConfig = readConfig(), agentId?: string): Promise<ReadonlyArray<Instance>> => config.store.listInstances(config.tenantId, agentId);

export const getInstance = async (id: string, config: KernelConfig = readConfig()): Promise<Instance | undefined> => config.store.getInstance(config.tenantId, id);

export interface InstanceMemory
{
    readonly store: MemoryStore;
    readonly memories: ReadonlyArray<{ readonly path: string; readonly content: string; readonly updatedAt: string }>;
    readonly versions: ReadonlyArray<{ readonly path: string; readonly operation: string; readonly actor: string; readonly createdAt: string }>;
}

/** 판을 쓴 이의 글. 세션은 세션 번호, 사람은 사람 번호, 앱은 `app:<앱 번호>` 다 */
const actorLabel = (actor: MemoryActor): string =>
{
    switch (actor.type)
    {
        case "session_actor":
            return actor.sessionId;
        case "user_actor":
            return actor.userId;
        case "app_actor":
            return `app:${actor.appId}`;
    }
};

/** 인스턴스의 메모리와 그 판. 곁칸이 보인다 */
export const instanceMemory = async (id: string, config: KernelConfig = readConfig()): Promise<InstanceMemory | undefined> =>
{
    const instance = await getInstance(id, config);
    const store = instance === undefined ? undefined : await config.store.getMemoryStore(config.tenantId, instance.memoryStoreId);

    if (instance === undefined || store === undefined)
    {
        return undefined;
    }

    const [memories, versions] = await Promise.all([config.store.listMemories(config.tenantId, store.id), config.store.memoryVersions(config.tenantId, store.id)]);

    return {
        store,
        memories: memories.map(({ path, content, updatedAt }) => ({ path, content, updatedAt })),
        versions: versions.map((version) => ({ path: version.path, operation: version.operation, actor: actorLabel(version.actor), createdAt: version.createdAt })),
    };
};

const filesUnder = (dir: string): ReadonlyArray<string> =>
    existsSync(dir)
        ? readdirSync(dir).flatMap((name) =>
        {
            const full = join(dir, name);

            return statSync(full).isDirectory() ? filesUnder(full) : [full];
        })
        : [];

/** 저장소의 메모리를 홈에 펼친다. 홈에만 있는 파일은 지우고, 어긋난 파일은 저장소의 것으로 덮는다 */
export const pullMemory = async (instance: Instance, config: KernelConfig): Promise<void> =>
{
    const store = await config.store.getMemoryStore(config.tenantId, instance.memoryStoreId);

    if (store === undefined)
    {
        return;
    }

    const dir = memoryDirOf(instance.home, store);
    const memories = await config.store.listMemories(config.tenantId, store.id);
    const kept = new Set(memories.map((memory) => join(dir, memory.path)));

    mkdirSync(dir, { recursive: true });
    filesUnder(dir).filter((file) => !kept.has(file)).forEach((file) => rmSync(file, { force: true }));

    for (const memory of memories)
    {
        const file = join(dir, memory.path);

        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, memory.content);
    }
};

/** 홈에서 바뀐 메모리를 그 세션이 쓴 판으로 저장소에 적는다. 적은 경로를 돌려준다 */
export const pushMemory = async (instance: Instance, sessionId: string, config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<string>> =>
{
    const store = await config.store.getMemoryStore(config.tenantId, instance.memoryStoreId);

    if (store === undefined)
    {
        return [];
    }

    const dir = memoryDirOf(instance.home, store);
    const actor = { type: "session_actor", sessionId } as const;
    const local = new Map(filesUnder(dir).map((file) => [relative(dir, file).split(sep).join("/"), readFileSync(file, "utf8")] as const));
    const stored = await config.store.listMemories(config.tenantId, store.id);
    const changes = [
        ...[...local].filter(([path, content]) => validMemoryPath(path) && fitsMemory(content)).map(([path, content]) => ({ path, content })),
        ...stored.filter((memory) => !local.has(memory.path)).map((memory) => ({ path: memory.path, content: null })),
    ];
    const written = await Promise.all(changes.map((change) => config.store.writeMemory(config.tenantId, store.id, { id: randomUUID(), ...change, actor, now: now.toISOString() })));

    return written.flatMap((version) => (version === undefined ? [] : [version.path]));
};

/**
 * 정의의 버전을 Agent SDK 의 선택으로 옮긴다.
 *
 * - 시스템 프롬프트: 클로드 코드의 기본 프롬프트 뒤에 정의의 프롬프트와 메모리 저장소의 자리를 덧붙인다.
 * - 기본 제공 도구(`agent_toolset_20260401`): Managed Agents 의 이름을 클로드 코드의 도구로 옮긴다(bash → Bash 등).
 *   늘 허용은 `allowedTools`, 끄기는 `disallowedTools`, 늘 묻기는 PreToolUse 훅이 「묻기」로 돌려보낸다(`alwaysAsk`).
 *   자동은 그대로 두어 클로드 코드의 권한 방식(「자동」이면 분류기)이 정한다. 묶음을 뺐으면 여덟을 모두 끈다.
 * - MCP(`mcp_toolset`): 서버 하나의 도구 묶음은 `mcp__<서버>` 로, 도구 하나는 `mcp__<서버>__<도구>` 로 옮긴다. 서버는 HTTP 로 붙는다.
 * - 훅: 세션 설정의 `hooks` 로 넘긴다.
 * - 메모리: 홈의 `.memory/<저장소>/` 를 클로드 코드의 자동 메모리 자리(`autoMemoryDirectory`)로 넘긴다. 클로드 코드가 세션을
 *   열 때 그 자리의 `MEMORY.md` 를 스스로 읽고, 메모리를 찾는 곳도 그 한 곳이 된다.
 *
 * ⚠ 모델 · 노력 · 권한 방식은 정의가 기본값을 주고, 사람이 입력칸에서 고른 것이 이긴다(`NewSession` 이 정의의 값으로 채운다).
 * ⚠ 스킬은 장부에만 둔다. SDK 에 넘기는 일은 실물 녹취로 확인한 뒤에 한다.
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
    /** 클로드 코드의 자동 메모리 자리. 배포의 메모리 저장소를 펼친 폴더다 */
    readonly memoryDirectory?: string;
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

export const definitionOptions = (definition: AgentConfig, memory: Pick<MemoryStore, "name" | "description"> | undefined, home?: string): DefinitionOptions =>
{
    const placed: Placed = { allowed: [], disallowed: [], ask: [] };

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
        appendSystemPrompt: [definition.system ?? "", memory === undefined ? "" : memoryNote(memory)].filter((part) => part.trim() !== "").join("\n\n"),
        allowedTools: placed.allowed,
        disallowedTools: placed.disallowed,
        alwaysAsk: placed.ask,
        mcpServers: Object.fromEntries(definition.mcp_servers.map((server) => [server.name, { type: "http" as const, url: server.url }])),
        ...(memory === undefined || home === undefined ? {} : { memoryDirectory: memoryDirOf(home, memory) }),
        hooks: definition.hooks.reduce<Record<string, Array<{ hooks: Array<{ type: "command"; command: string }> }>>>((all, hook) => ({ ...all, [hook.event]: [...(all[hook.event] ?? []), { hooks: [{ type: "command", command: hook.command }] }] }), {}),
    };
};

/** 늘 묻는 도구인지. 이름이 같거나, `__` 로 끝나는 줄이면 그 이름으로 시작하는지 본다 */
export const mustAsk = (alwaysAsk: ReadonlyArray<string>, toolName: string): boolean =>
    alwaysAsk.some((rule) => (rule.endsWith("__") ? toolName.startsWith(rule) : toolName === rule));
