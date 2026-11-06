import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

import { fitsMemory, MEMORY_DIR, validMemoryPath, type Instance, type MemoryStore } from "@os-playground/agents";
import { memoryReadScopes, memoryScopeKey, type Audience } from "@os-playground/collab";

import { rosterOf } from "./access";
import type { KernelConfig } from "./config";

/**
 * 배포의 기억을 차례 앞에 펼치고 뒤에 적는다(5단계 · 12b). 기억은 공개 범위마다 나뉜다(조직 공개 · 비공개 채널마다 · DM 의 사람마다).
 *
 * | 자리 | 무엇 |
 * |---|---|
 * | `<홈>/.memory/<저장소>/<쓰는 범위>/` | 지금 대화의 범위. 클로드 코드의 자동 메모리 자리(`autoMemoryDirectory`)로 넘기고 `MEMORY.md` 를 쓴다 |
 * | `<홈>/.memory/<저장소>/<읽을 범위>/` | 지금 대화를 보는 사람이 모두 볼 수 있는 다른 범위. 읽기 전용 파일로 펼치고 적지 않는다 |
 *
 * ⚠ **범위는 도메인이 고른다**(`memoryReadScopes`: 쓰는 범위가 맨 앞). 비공개 채널에서 쓴 기억은 공개 채널의 차례에 펼쳐지지 않는다.
 * ⚠ **볼 수 없는 범위는 홈에서 지운다.** 에이전트는 셸로 홈의 어느 파일이든 읽을 수 있어서, 지난 차례에 펼친 다른 범위의 폴더를 남기면
 *    그대로 샌다. 펼칠 범위가 아닌 폴더와 저장소 폴더 바로 아래의 파일(12b 전의 자리)은 차례마다 지운다.
 * ⚠ **적는 것은 쓰는 범위의 폴더뿐이다.** 읽기 전용 폴더에 적은 것은 다음 차례에 저장소의 것으로 덮인다. 쓰는 폴더가 없으면(같은 배포의
 *    다른 차례가 지웠으면) 아무것도 지우지 않고 건너뛴다. 없는 파일을 지운 것으로 읽으면 기억을 통째로 잃는다.
 * ⚠ 같은 배포의 차례 둘이 다른 범위로 동시에 돌면 서로의 폴더를 지울 수 있다. 홈이 배포마다 하나라서다(`docs/findings.md`).
 */
export interface MemoryLayout
{
    /** 저장소를 펼친 뿌리(`.memory/<저장소>/`) */
    readonly root: string;
    /** 지금 대화의 범위와 그 폴더. 자동 메모리 자리다 */
    readonly writable: { readonly scope: string; readonly dir: string };
    /** 읽기만 하는 범위와 그 폴더 */
    readonly readOnly: ReadonlyArray<{ readonly scope: string; readonly dir: string }>;
}

/** 저장소를 펼친 뿌리 */
export const memoryDirOf = (home: string, store: Pick<MemoryStore, "name">): string => join(home, MEMORY_DIR, store.name);

/** 범위 하나가 펼쳐지는 폴더. `org` · `team-<번호>` · `project-<번호>` · `person-<사람 번호>` 다 */
export const scopeDirOf = (home: string, store: Pick<MemoryStore, "name">, scope: string): string => join(memoryDirOf(home, store), scope.replace(":", "-"));

const filesUnder = (dir: string): ReadonlyArray<string> =>
    existsSync(dir)
        ? readdirSync(dir).flatMap((name) =>
        {
            const full = join(dir, name);

            return statSync(full).isDirectory() ? filesUnder(full) : [full];
        })
        : [];

/** 읽기 전용으로 둔 파일도 지우거나 덮을 수 있게 먼저 쓸 수 있게 돌린다 */
const unlock = (path: string): void =>
{
    if (!existsSync(path))
    {
        return;
    }

    if (statSync(path).isDirectory())
    {
        filesUnder(path).forEach((file) => chmodSync(file, 0o644));

        return;
    }

    chmodSync(path, 0o644);
};

const layoutOf = (home: string, store: MemoryStore, scopes: ReadonlyArray<string>): MemoryLayout =>
{
    const [write = "org", ...rest] = scopes;

    return {
        root: memoryDirOf(home, store),
        writable: { scope: write, dir: scopeDirOf(home, store, write) },
        readOnly: rest.map((scope) => ({ scope, dir: scopeDirOf(home, store, scope) })),
    };
};

/** 범위 하나를 폴더에 맞춘다. 저장소에 없는 파일은 지우고, 어긋난 파일은 저장소의 것으로 덮는다 */
const place = async (store: MemoryStore, scope: string, dir: string, readOnly: boolean, config: KernelConfig): Promise<void> =>
{
    const memories = await config.store.listMemories(config.tenantId, store.id, scope);
    const kept = new Set(memories.map((memory) => join(dir, memory.path)));

    mkdirSync(dir, { recursive: true });
    filesUnder(dir).filter((file) => !kept.has(file)).forEach((file) => rmSync(file, { force: true }));

    for (const memory of memories)
    {
        const file = join(dir, memory.path);

        mkdirSync(dirname(file), { recursive: true });
        unlock(file);
        writeFileSync(file, memory.content);

        if (readOnly)
        {
            chmodSync(file, 0o444);
        }
    }
};

/**
 * 차례 앞에 지금 대화의 청중이 볼 수 있는 범위를 홈에 펼친다. 쓰는 범위는 쓸 수 있게, 나머지는 읽기 전용으로 펼치고, 볼 수 없는 범위의
 * 폴더는 지운다. 저장소가 없으면 `undefined` 다.
 */
export const pullMemory = async (instance: Instance, audience: Audience, config: KernelConfig): Promise<MemoryLayout | undefined> =>
{
    const [store, roster] = await Promise.all([config.store.getMemoryStore(config.tenantId, instance.memoryStoreId), rosterOf(config)]);

    if (store === undefined)
    {
        return undefined;
    }

    const layout = layoutOf(instance.home, store, memoryReadScopes(audience, roster).map(memoryScopeKey));
    const folders = new Set([layout.writable.dir, ...layout.readOnly.map((each) => each.dir)]);

    mkdirSync(layout.root, { recursive: true });

    for (const name of readdirSync(layout.root))
    {
        const full = join(layout.root, name);

        if (!folders.has(full))
        {
            unlock(full);
            rmSync(full, { recursive: true, force: true });
        }
    }

    await place(store, layout.writable.scope, layout.writable.dir, false, config);

    for (const each of layout.readOnly)
    {
        await place(store, each.scope, each.dir, true, config);
    }

    return layout;
};

/** 허락받은 기억 파일 하나(`widening.ts`). 범위의 열쇠와 그 범위 안의 경로다 */
export interface ApprovedFile
{
    readonly scope: string;
    readonly path: string;
}

/**
 * 차례 뒤에 쓰는 범위의 폴더에서 바뀐 파일을 그 세션이 쓴 판으로 저장소에 적는다. 적은 경로를 돌려준다.
 *
 * ⚠ DM 을 연 사람이 승인 카드로 허락한 파일(`approved`)은 읽기 전용으로 펼친 범위의 것이어도 그 파일 하나만 그 범위에 적는다(2026-11-06).
 *    허락받지 않은 읽기 전용 폴더의 파일은 지금처럼 적지 않고 다음 차례에 덮인다.
 */
export const pushMemory = async (instance: Instance, sessionId: string, audience: Audience, config: KernelConfig, now: Date = new Date(), approved: ReadonlyArray<ApprovedFile> = []): Promise<ReadonlyArray<string>> =>
{
    const widened = await pushApproved(instance, sessionId, approved, config, now);

    const [store, roster] = await Promise.all([config.store.getMemoryStore(config.tenantId, instance.memoryStoreId), rosterOf(config)]);
    const scope = memoryReadScopes(audience, roster).map(memoryScopeKey)[0] ?? "org";
    const dir = store === undefined ? undefined : scopeDirOf(instance.home, store, scope);

    if (store === undefined || dir === undefined || !existsSync(dir))
    {
        return widened;
    }

    const actor = { type: "session_actor", sessionId } as const;
    const local = new Map(filesUnder(dir).map((file) => [relative(dir, file).split(sep).join("/"), readFileSync(file, "utf8")] as const));
    const stored = await config.store.listMemories(config.tenantId, store.id, scope);
    const changes = [
        ...[...local].filter(([path, content]) => validMemoryPath(path) && fitsMemory(content)).map(([path, content]) => ({ path, content })),
        ...stored.filter((memory) => !local.has(memory.path)).map((memory) => ({ path: memory.path, content: null })),
    ];
    const written = await Promise.all(changes.map((change) => config.store.writeMemory(config.tenantId, store.id, { id: randomUUID(), ...change, scope, actor, now: now.toISOString() })));

    return [...widened, ...written.flatMap((version) => (version === undefined ? [] : [version.path]))];
};

/** 허락받은 파일을 그 범위에 적는다. 파일이 없거나 경로 · 크기의 규칙에 맞지 않으면 건너뛴다 */
const pushApproved = async (instance: Instance, sessionId: string, approved: ReadonlyArray<ApprovedFile>, config: KernelConfig, now: Date): Promise<ReadonlyArray<string>> =>
{
    const store = approved.length === 0 ? undefined : await config.store.getMemoryStore(config.tenantId, instance.memoryStoreId);

    if (store === undefined)
    {
        return [];
    }

    const written = await Promise.all(approved.map(async ({ scope, path }) =>
    {
        const file = join(scopeDirOf(instance.home, store, scope), path);
        const content = validMemoryPath(path) && existsSync(file) ? readFileSync(file, "utf8") : undefined;

        return content === undefined || !fitsMemory(content)
            ? undefined
            : config.store.writeMemory(config.tenantId, store.id, { id: randomUUID(), path, content, scope, actor: { type: "session_actor", sessionId }, now: now.toISOString() });
    }));

    return written.flatMap((version) => (version === undefined ? [] : [version.path]));
};

/** 시스템 프롬프트에 붙이는 기억의 자리. 쓰는 폴더와 읽기 전용 폴더를 작업 폴더에서 본 경로로 알린다 */
export const scopedMemoryNote = (store: Pick<MemoryStore, "name" | "description">, layout: MemoryLayout, home: string): string =>
{
    const at = (dir: string): string => `${relative(home, dir).split(sep).join("/")}/`;

    return [
        `메모리 저장소 「${store.name}」에서 이 대화의 기억이 작업 폴더의 ${at(layout.writable.dir)} 에 있습니다.`,
        store.description ?? "",
        "일을 시작하기 전에 읽고, 다음 세션에도 남길 것은 그 폴더의 파일로 적으세요. 비밀번호나 열쇠는 적지 마세요.",
        layout.readOnly.length === 0 ? "" : `함께 읽을 수 있는 다른 기억은 ${layout.readOnly.map((each) => at(each.dir)).join(" · ")} 에 읽기 전용으로 있습니다. 거기에는 적지 마세요. 적어도 남지 않습니다.`,
    ].filter((line) => line !== "").join(" ");
};
