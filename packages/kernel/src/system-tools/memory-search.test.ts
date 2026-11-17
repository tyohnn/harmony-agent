import { randomUUID } from "node:crypto";

import { beforeAll, describe, expect, it } from "vitest";

import { ensureTenant, localConfig } from "../config";
import { readDriveFile, writeDriveFile } from "../drive";
import { memoryPrompt } from "../memory-context";
import { hireInLedger } from "../testing/fixtures";
import { SYSTEM_TOOLS } from "./index";
import type { ToolCaller, ToolOutcome } from "./registry";

/**
 * 메모리 찾기와 읽은 때(2026-11-06). `memory.search` 는 이 세션의 자리들에서 낱말로 메모리 파일을 찾고, 실제로 연 파일(`memory.view`)만 읽은 때가
 * 오른다. 세션에 로드하는 목록은 프롬프트 인덱스의 차례이고 폐기한 것은 빠지며, 충돌 · 낡음이 붙는다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { copy: "", minji: "00000000-0000-4000-8000-0000000000e1" };

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === name);

    if (tool === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return tool.call(input, caller, config);
};

const data = (outcome: ToolOutcome): Readonly<Record<string, unknown>> => (outcome.ok ? outcome.data : { message: outcome.message });

const dmOf = async (): Promise<ToolCaller> =>
{
    const id = randomUUID();

    await config.store.createSession({ id, tenantId: config.tenantId, header: { kind: "header", version: 1, prompt: "찾아 줘", model: "m", recordedAt: "2026-11-06T05:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-06T05:00:00.000Z", instanceId: cast.copy, openedBy: cast.minji });

    return { sessionId: id, instanceId: cast.copy };
};

const note = (name: string, description: string, body: string, extra = ""): string => `---\nname: ${name}\ndescription: ${description}\n${extra}---\n${body}`;

beforeAll(async () =>
{
    await ensureTenant(config);
    cast.copy = await hireInLedger(config, "카피");
    await config.store.ensureMember(config.tenantId, { userId: cast.minji, role: "member", name: "민지" });

    const dm = { kind: "dm", instanceId: cast.copy, userId: cast.minji } as const;
    const by = { type: "user_actor", userId: cast.minji } as const;

    await writeDriveFile(dm, { path: "memory/tone.md", content: note("말투", "보고서의 말투", "보고서는 해요체로 쓴다.") }, by, config);
    await writeDriveFile(dm, { path: "memory/lunch.md", content: note("점심", "좋아하는 점심", "점심은 국수를 좋아한다.") }, by, config);
    await writeDriveFile(dm, { path: "memory/old.md", content: note("옛 말투", "지난 말투", "보고서는 합쇼체로 쓴다.", "status: deprecated\n") }, by, config);
    await writeDriveFile(dm, { path: "memory/pinned.md", content: note("고정", "늘 볼 것", "회의는 짧게.", "pinned: true\n") }, by, config);
});

describe("메모리 찾기", () =>
{
    it("이름 · 설명 · 본문에 걸린 파일을 차례로 찾고, 폐기한 파일은 찾지 않는다", async () =>
    {
        const dm = await dmOf();
        const hits = data(await call("memory.search", { query: "보고서 말투" }, dm)).hits;

        expect(hits).toEqual([{ path: "/memories/dm/tone.md", name: "말투", line: "보고서는 해요체로 쓴다.", score: expect.any(Number) }]);
        expect(data(await call("memory.search", { query: "없는말" }, dm)).hits).toEqual([]);
    });

    it("찾기와 목록으로는 읽은 때가 오르지 않고, memory_view 로 연 파일만 오른다", async () =>
    {
        const dm = await dmOf();
        const space = { kind: "dm", instanceId: cast.copy, userId: cast.minji } as const;
        const by = { type: "user_actor", userId: cast.minji } as const;

        await call("memory.search", { query: "점심" }, dm);
        await call("memory.view", { path: "/memories/dm" }, dm);
        expect((await readDriveFile(space, "memory/lunch.md", by, config))?.meta?.lastReferencedAt).toBeUndefined();

        await call("memory.view", { path: "/memories/dm/lunch.md" }, dm);
        expect((await readDriveFile(space, "memory/lunch.md", by, config))?.meta?.lastReferencedAt).toEqual(expect.any(String));
    });

    it("세션에 로드하는 목록은 고정한 것이 맨 앞이고 폐기한 것은 빠진다", async () =>
    {
        const dm = await dmOf();
        const prompt = await memoryPrompt(dm.sessionId, cast.copy, config) ?? "";
        const lines = prompt.split("\n").filter((line) => line.startsWith("- /memories/dm/") && line.includes(".md"));

        expect(lines[0]).toContain("/memories/dm/pinned.md");
        expect(prompt).not.toContain("/memories/dm/old.md");
        expect(prompt).toContain("mcp__os__memory_search");
    });
});
