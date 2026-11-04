import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";

import { fitsMemory, MEMORY_DIR, memoryNote, validMemoryPath, type Agent, type AgentConfig, type AgentVersion, type Instance, type MemoryStore } from "@os-playground/agents";

import { ensureTenant, readConfig, type KernelConfig } from "./config";
import { seedFolder } from "./workspace";

/**
 * 정의와 인스턴스. 정의를 만들고 고치면 버전이 쌓이고, 고용하면 인스턴스가 선다(5단계).
 *
 * ⚠ **인스턴스는 정의 하나에 자기 홈 폴더와 메모리 저장소를 붙인 것이다.** 같은 정의를 둘 고용하면 홈도 저장소도 둘이다.
 *    Managed Agents 가 에이전트 설정 하나에 메모리 저장소를 사람마다 따로 붙이는 방식과 같다.
 * ⚠ **홈 폴더는 저장소 밖, 사람의 홈 아래에 둔다**(`~/.os-playground/homes/<번호>`). 임시 폴더는 다시 켜면 비고, 저장소 안은
 *    에이전트가 이 저장소의 CLAUDE.md 를 읽는다(`workspace.ts`). 처음 고용할 때 본보기 저장소를 펼친다.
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

/** 고용한다. 메모리 저장소와 홈 폴더를 새로 세우고 인스턴스를 장부에 적는다. 없는 정의면 `undefined` */
export const hire = async (agentId: string, name: string, config: KernelConfig = readConfig(), now: Date = new Date()): Promise<Instance | undefined> =>
{
    const agent = await config.store.getAgent(config.tenantId, agentId);

    if (agent === undefined || name.trim() === "")
    {
        return undefined;
    }

    const id = randomUUID();
    const home = join(homesDir(), id);
    const memory = await config.store.createMemoryStore(config.tenantId, { id: randomUUID(), name: storeName(name), description: `「${name.trim()}」(${agent.config.name})의 기억`, createdAt: now.toISOString() });

    seedFolder(config.root, home, [`${MEMORY_DIR}/`]);
    mkdirSync(memoryDirOf(home, memory), { recursive: true });

    return config.store.hire(config.tenantId, { id, agentId, name: name.trim(), home, memoryStoreId: memory.id, hiredAt: now.toISOString() });
};

export const listInstances = async (config: KernelConfig = readConfig(), agentId?: string): Promise<ReadonlyArray<Instance>> => config.store.listInstances(config.tenantId, agentId);

export const getInstance = async (id: string, config: KernelConfig = readConfig()): Promise<Instance | undefined> => config.store.getInstance(config.tenantId, id);

export interface InstanceMemory
{
    readonly store: MemoryStore;
    readonly memories: ReadonlyArray<{ readonly path: string; readonly content: string; readonly updatedAt: string }>;
    readonly versions: ReadonlyArray<{ readonly path: string; readonly operation: string; readonly actor: string; readonly createdAt: string }>;
}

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
        versions: versions.map((version) => ({ path: version.path, operation: version.operation, actor: version.actor.type === "session_actor" ? version.actor.sessionId : version.actor.userId, createdAt: version.createdAt })),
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
 * - 도구: `always_allow` 는 묻지 않고(`allowedTools`), `never` 는 쓰지 못한다(`disallowedTools`). `always_ask` 는 권한 방식이 정한다.
 * - MCP 서버 · 훅: SDK 의 `mcpServers` 와 세션 설정의 `hooks` 로 넘긴다.
 *
 * ⚠ 모델 · 노력 · 권한 방식은 정의가 기본값을 주고, 사람이 입력칸에서 고른 것이 이긴다(`NewSession` 이 정의의 값으로 채운다).
 * ⚠ 스킬은 장부에만 둔다. SDK 에 넘기는 일은 실물 녹취로 확인한 뒤에 한다.
 */
export interface DefinitionOptions
{
    readonly appendSystemPrompt: string;
    readonly allowedTools: ReadonlyArray<string>;
    readonly disallowedTools: ReadonlyArray<string>;
    readonly mcpServers: Readonly<Record<string, { type: "stdio"; command: string; args: Array<string> } | { type: "http"; url: string }>>;
    readonly hooks: Readonly<Record<string, Array<{ hooks: Array<{ type: "command"; command: string }> }>>>;
}

export const definitionOptions = (definition: AgentConfig, memory: Pick<MemoryStore, "name" | "description"> | undefined): DefinitionOptions => ({
    appendSystemPrompt: [definition.system ?? "", memory === undefined ? "" : memoryNote(memory)].filter((part) => part.trim() !== "").join("\n\n"),
    allowedTools: definition.tools.filter((tool) => tool.policy === "always_allow").map((tool) => tool.name),
    disallowedTools: definition.tools.filter((tool) => tool.policy === "never").map((tool) => tool.name),
    mcpServers: Object.fromEntries(definition.mcpServers.map((server) => [server.name, server.type === "stdio" ? { type: "stdio" as const, command: server.command, args: [...(server.args ?? [])] } : { type: "http" as const, url: server.url }])),
    hooks: definition.hooks.reduce<Record<string, Array<{ hooks: Array<{ type: "command"; command: string }> }>>>((all, hook) => ({ ...all, [hook.event]: [...(all[hook.event] ?? []), { hooks: [{ type: "command", command: hook.command }] }] }), {}),
});
