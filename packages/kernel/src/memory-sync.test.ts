import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Instance, type MemoryStore } from "@os-playground/agents";
import { type Audience } from "@os-playground/collab";
import { type Principal } from "@os-playground/org";

import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire, instanceMemory } from "./instances";
import { memoryDirOf, pullMemory, pushMemory, scopeDirOf } from "./memory-sync";
import { createTeam } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 범위별 기억(12b). 차례 앞에 지금 대화의 청중이 볼 수 있는 범위만 펼치고(쓰는 범위는 쓸 수 있게, 나머지는 읽기 전용), 차례 뒤에는 쓰는
 * 범위에만 적는다.
 */
const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let instance: Instance;
let store: MemoryStore;
const teams = { open: "", secret: "" };

const write = async (scope: string | undefined, path: string, content: string): Promise<void> =>
{
    await me.store.writeMemory(me.tenantId, instance.memoryStoreId, { id: crypto.randomUUID(), path, content, actor: { type: "user_actor", userId: LOCAL_USER.id }, now: "2026-11-05T00:00:00.000Z", ...(scope === undefined ? {} : { scope }) });
};

const dir = (scope: string): string => scopeDirOf(instance.home, store, scope);

const present = <T>(value: T | undefined, what: string): T =>
{
    if (value === undefined)
    {
        throw new Error(`${what}이 없다`);
    }

    return value;
};

beforeAll(async () =>
{
    temp = tempRoot("kernel-memory-sync-");
    me = temp.config;

    const agent = await createAgent(blankConfig("카피"), me);

    instance = present(await hire(agent.id, { name: "카피" }, me), "배포");
    store = present(await me.store.getMemoryStore(me.tenantId, instance.memoryStoreId), "저장소");
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    teams.open = (await createTeam("마케팅", me))?.id ?? "";
    teams.secret = (await createTeam("인수 준비", me, new Date(), { visibility: "private" }))?.id ?? "";
    await write(undefined, "MEMORY.md", "공개 기억");
    await write(`team:${teams.secret}`, "MEMORY.md", "인수 대상은 가나 커피");
    await write(`person:${COLLEAGUE_USER.id}`, "MEMORY.md", "동료는 짧은 답을 좋아한다");
});

afterAll(() => temp.cleanup());

describe("범위별 기억(12b)", () =>
{
    it("비공개 채널에서 쓴 기억은 공개 채널의 차례에 펼쳐지지 않는다. 지난 차례에 펼친 폴더도 지운다", async () =>
    {
        const secret: Audience = { kind: "channel", channel: { kind: "team", teamId: teams.secret } };
        const open: Audience = { kind: "channel", channel: { kind: "team", teamId: teams.open } };

        await pullMemory(instance, secret, me);
        expect(readFileSync(join(dir(`team:${teams.secret}`), "MEMORY.md"), "utf8")).toBe("인수 대상은 가나 커피");

        const layout = await pullMemory(instance, open, me);

        expect(layout?.writable).toEqual({ scope: "org", dir: dir("org") });
        expect(layout?.readOnly).toEqual([]);
        expect(existsSync(dir(`team:${teams.secret}`))).toBe(false);
        expect(readFileSync(join(dir("org"), "MEMORY.md"), "utf8")).toBe("공개 기억");
    });

    it("비공개 채널의 차례에는 그 채널의 기억을 쓸 수 있게, 조직 공개의 기억을 읽기 전용으로 펼친다", async () =>
    {
        const layout = await pullMemory(instance, { kind: "channel", channel: { kind: "team", teamId: teams.secret } }, me);

        expect(layout?.writable.scope).toBe(`team:${teams.secret}`);
        expect(layout?.readOnly.map((each) => each.scope)).toEqual(["org"]);
        expect(statSync(join(dir("org"), "MEMORY.md")).mode & 0o222).toBe(0);
        expect(statSync(join(dir(`team:${teams.secret}`), "MEMORY.md")).mode & 0o200).not.toBe(0);
    });

    it("DM 에는 그 사람의 기억과 조직 공개가 펼쳐지고, 다른 사람의 DM 기억과 그 사람이 볼 수 없는 비공개 채널의 기억은 펼쳐지지 않는다", async () =>
    {
        const layout = await pullMemory(instance, { kind: "person", userId: COLLEAGUE_USER.id }, me);

        expect(layout?.writable.scope).toBe(`person:${COLLEAGUE_USER.id}`);
        expect(layout?.readOnly.map((each) => each.scope)).toEqual(["org"]);
        expect(existsSync(dir(`team:${teams.secret}`))).toBe(false);

        const mine = await pullMemory(instance, { kind: "person", userId: LOCAL_USER.id }, me);

        expect(mine?.readOnly.map((each) => each.scope)).toEqual(["org", `team:${teams.secret}`]);
        expect(existsSync(dir(`person:${COLLEAGUE_USER.id}`))).toBe(false);
    });

    it("쓰기는 지금 대화의 범위에만 한다. 읽기 전용 폴더에 적은 것은 남지 않고 다음 차례에 저장소의 것으로 돌아간다", async () =>
    {
        const audience: Audience = { kind: "channel", channel: { kind: "team", teamId: teams.secret } };
        const layout = await pullMemory(instance, audience, me);
        writeFileSync(join(layout?.writable.dir ?? "", "결정.md"), "인수가는 비밀");
        writeFileSync(join(dir("org"), "새것.md"), "공개로 새려는 글");

        expect(await pushMemory(instance, "s-1", audience, me)).toEqual(["결정.md"]);
        expect((await me.store.listMemories(me.tenantId, instance.memoryStoreId, "org")).map((memory) => memory.path)).toEqual(["MEMORY.md"]);
        expect((await me.store.listMemories(me.tenantId, instance.memoryStoreId, `team:${teams.secret}`)).map((memory) => memory.path)).toEqual(["MEMORY.md", "결정.md"]);

        await pullMemory(instance, audience, me);

        expect(existsSync(join(dir("org"), "새것.md"))).toBe(false);
    });

    it("쓰는 폴더가 없으면(같은 배포의 다른 차례가 지웠으면) 아무것도 지우지 않는다", async () =>
    {
        await pullMemory(instance, { kind: "org" }, me);

        expect(await pushMemory(instance, "s-2", { kind: "person", userId: COLLEAGUE_USER.id }, me)).toEqual([]);
        expect(await me.store.listMemories(me.tenantId, instance.memoryStoreId, `person:${COLLEAGUE_USER.id}`)).toHaveLength(1);
    });

    it("12b 전의 자리(저장소 폴더 바로 아래)에 남은 파일은 지우고, 범위 없이 적은 지난 기억은 조직 공개로 펼친다", async () =>
    {
        mkdirSync(memoryDirOf(instance.home, store), { recursive: true });
        writeFileSync(join(memoryDirOf(instance.home, store), "MEMORY.md"), "옛 자리의 기억");

        await pullMemory(instance, { kind: "org" }, me);

        expect(existsSync(join(memoryDirOf(instance.home, store), "MEMORY.md"))).toBe(false);
        expect(readFileSync(join(dir("org"), "MEMORY.md"), "utf8")).toBe("공개 기억");
    });

    it("사람이 배포의 메모리를 들여다보면 볼 수 있는 범위의 기억만 보인다", async () =>
    {
        const colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);

        expect((await instanceMemory(instance.id, colleague))?.memories.map((memory) => memory.scope)).toEqual(["org", `person:${COLLEAGUE_USER.id}`]);
        expect((await instanceMemory(instance.id, me))?.memories.map((memory) => memory.scope)).toContain(`team:${teams.secret}`);
    });
});
