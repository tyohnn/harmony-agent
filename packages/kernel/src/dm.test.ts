import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";

import { kernelFor, localConfig, type KernelConfig } from "./config";
import { dmSessionOf, sendToDm } from "./dm";
import { whenIdle } from "./idle";
import { createAgent, hire } from "./instances";
import { flushSession, forgetSessions, listSessions, setSessionFlags } from "./sessions";

/**
 * DM 은 배포와 사람 사이의 대화 하나다(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 * 같은 배포에게 다시 말하면 그 대화를 잇고, 그 대화는 연 사람만 본다.
 */
let root = "";
let jisu: KernelConfig;
let seoyeon: KernelConfig;
let deploymentId = "";
const previous = { workspaces: process.env.KERNEL_WORKSPACES, homes: process.env.KERNEL_HOMES, seats: process.env.KERNEL_SEATS };

const NOW = new Date("2026-11-08T09:00:00.000Z");

/** 말 하나와 답 하나로 끝나는 녹화. DM 의 턴마다 따로 녹화한 것을 흉내 낸다 */
const recording = (name: string, text: string, answer: string): void =>
{
    const lines = [
        { kind: "header", version: 1, prompt: text, model: "m", recordedAt: "2026-11-08T00:00:00.000Z", sdkVersion: "0.0.0" },
        { kind: "event", at: 0, event: { kind: "user.said", text } },
        { kind: "event", at: 1, event: { kind: "assistant.text", messageId: "m1", index: 0, text: answer } },
        { kind: "event", at: 2, event: { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } } },
    ];

    writeFileSync(join(root, "recordings", name), `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
};
const person = (userId: string, name: string, role: "owner" | "member"): Principal => ({ kind: "person", userId, name, role });

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-dm-"));
    process.env.KERNEL_WORKSPACES = join(root, "workspaces");
    process.env.KERNEL_HOMES = join(root, "homes");
    process.env.KERNEL_SEATS = join(root, "seats");
    writeFileSync(join(root, "turbo.json"), "{}");
    mkdirSync(join(root, "examples", "sample-project"), { recursive: true });
    writeFileSync(join(root, "examples", "sample-project", "README.md"), "# 본보기\n");
    mkdirSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk"), { recursive: true });
    writeFileSync(join(root, "node_modules", "@anthropic-ai", "claude-agent-sdk", "package.json"), JSON.stringify({ version: "0.0.0" }));
    mkdirSync(join(root, "recordings"));
    recording("20261108-000001.jsonl", "오늘 날씨 어때?", "맑아요");
    recording("20261108-000002.jsonl", "고마워", "천만에요");

    const base = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }, root);

    jisu = base;
    seoyeon = kernelFor(base.tenantId, person("00000000-0000-4000-8000-0000000003b2", "이서연", "member"), base);
    await base.store.ensureMember(base.tenantId, { userId: "00000000-0000-4000-8000-0000000003b2", role: "member", name: "이서연" }, NOW.toISOString());

    const agent = await createAgent(blankConfig("리서처"), base, NOW);

    deploymentId = (await hire(agent.id, { name: "리서처" }, base, NOW))?.id ?? "";
});

afterAll(() =>
{
    forgetSessions();
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_WORKSPACES", previous.workspaces], ["KERNEL_HOMES", previous.homes], ["KERNEL_SEATS", previous.seats]] as const)
    {
        if (value === undefined)
        {
            delete process.env[name];
        }
        else
        {
            process.env[name] = value;
        }
    }
});

const said = (text: string) => ({ text });

describe("DM 은 대화 하나다", () =>
{
    it("배포와 사람마다 DM 세션은 하나다. 다시 말하면 그 세션을 잇는다", async () =>
    {
        const first = await sendToDm(deploymentId, said("안녕"), jisu);
        const firstId = typeof first === "object" ? first.id : "";

        await flushSession(firstId);

        const second = await sendToDm(deploymentId, said("이어서 물어볼게"), jisu);

        expect(typeof second === "object" ? second.id : "").toBe(firstId);
        expect((await dmSessionOf(deploymentId, jisu))?.id).toBe(firstId);
        expect((await jisu.store.getSession(jisu.tenantId, firstId))?.header.dm).toBe(true);
    });

    it("남의 DM 세션은 이을 수도 볼 수도 없다. 같은 배포에게 말하면 제 DM 이 따로 선다", async () =>
    {
        const mine = await dmSessionOf(deploymentId, jisu);
        const theirs = await sendToDm(deploymentId, said("나도 물어볼게"), seoyeon);
        const theirsId = typeof theirs === "object" ? theirs.id : "";

        await flushSession(theirsId);

        expect(theirsId).not.toBe(mine?.id);
        expect((await dmSessionOf(deploymentId, seoyeon))?.id).toBe(theirsId);
        expect((await listSessions(seoyeon)).map((session) => session.id)).not.toContain(mine?.id);
    });

    it("목록의 DM 표시는 그 DM 을 연 사람에게만 선다. 남의 DM 을 보는 소유자도 그 세션을 제 DM 으로 잡지 않는다", async () =>
    {
        const mine = await dmSessionOf(deploymentId, jisu);
        const theirs = await dmSessionOf(deploymentId, seoyeon);
        const listed = await listSessions(jisu);

        expect(listed.find((session) => session.id === mine?.id)?.dm).toBe(true);
        expect(listed.find((session) => session.id === theirs?.id)?.dm).toBeUndefined();
    });

    it("같은 배포라도 두 사람의 DM 자리는 따로다. 디스크와 메모리를 나누지 않는다", async () =>
    {
        const mine = await dmSessionOf(deploymentId, jisu);
        const theirs = await dmSessionOf(deploymentId, seoyeon);

        expect(mine?.header.seat).toBe(`${deploymentId}/dm:${mine?.openedBy ?? ""}`);
        expect(theirs?.header.seat).toBe(`${deploymentId}/dm:${theirs?.openedBy ?? ""}`);
        expect(mine?.header.seat).not.toBe(theirs?.header.seat);
    });

    it("보관한 DM 세션은 잇지 않고 새 DM 세션을 연다", async () =>
    {
        const before = await dmSessionOf(deploymentId, jisu);

        await setSessionFlags(before?.id ?? "", { archived: true }, jisu);

        const after = await sendToDm(deploymentId, said("새로 시작할게"), jisu);
        const afterId = typeof after === "object" ? after.id : "";

        await flushSession(afterId);

        expect(afterId).not.toBe(before?.id);
        expect((await dmSessionOf(deploymentId, jisu))?.id).toBe(afterId);
    });

    it("DM 의 재생은 턴마다 그 말의 녹화를 찾는다. 첫 메시지의 녹화가 거기서 끝나도 다음 메시지를 재생한다", async () =>
    {
        const agent = await createAgent(blankConfig("비서"), jisu, NOW);
        const secretary = (await hire(agent.id, { name: "비서" }, jisu, NOW))?.id ?? "";
        const first = await sendToDm(secretary, said("오늘 날씨 어때?"), jisu);
        const id = typeof first === "object" ? first.id : "";

        await whenIdle(id);
        await sendToDm(secretary, said("고마워"), jisu);
        await whenIdle(id);
        await flushSession(id);

        const answers = (await jisu.store.readEvents(id)).flatMap((entry) => (entry.kind === "event" && entry.event.kind === "assistant.text" ? [entry.event.text] : []));

        expect(answers).toEqual(["맑아요", "천만에요"]);
    });

    it("자리의 작업 폴더를 마련하지 못해 DM 을 열지 못하면 적은 세션을 남기지 않는다. 다음 메시지가 빈 세션으로 이어지지 않는다", async () =>
    {
        const agent = await createAgent(blankConfig("기록원"), jisu, NOW);
        const keeper = (await hire(agent.id, { name: "기록원" }, jisu, NOW))?.id ?? "";
        const blocked = join(root, "seats-blocked");
        const seats = process.env.KERNEL_SEATS;

        // ⚠ 자리의 뿌리를 파일로 두어 그 아래에 폴더를 만들지 못하게 한다. 운영의 쓸 수 없는 홈 폴더(ENOENT)를 흉내 낸다
        writeFileSync(blocked, "");
        process.env.KERNEL_SEATS = blocked;

        try
        {
            await expect(sendToDm(keeper, said("이번 주 할 일 정리해 줘"), jisu)).rejects.toThrow();
        }
        finally
        {
            process.env.KERNEL_SEATS = seats;
        }

        expect(await dmSessionOf(keeper, jisu)).toBeUndefined();
    });

    it("없는 배포에게는 DM 을 열지 않는다", async () =>
    {
        expect(await sendToDm("없는-배포", said("안녕"), jisu)).toBe("missing");
    });
});
