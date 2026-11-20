import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type AgentConfig, type TriggerTemplate } from "@os-playground/agents";
import { unattendedTurn } from "@os-playground/session";

import { channelFeed } from "./channels";
import { ensureTenant, systemKernel, type KernelConfig } from "./config";
import { signHook } from "./hooks";
import { whenIdle } from "./idle";
import { archiveAgent, createAgent, hire, updateAgent } from "./instances";
import { changeProjectTrigger, projectTriggers, projectTriggerSecret, receiveProjectHook, tickProjectTriggers } from "./project-triggers";
import { inviteToProject, removeFromProject } from "./projects";
import { projectInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 웹훅과 스케줄러를 프로젝트로(2026-11-18, 옮기는 차례 4). 「나」가 연 출시 프로젝트에 에이전트를 더하고 빼며, 그 에이전트 정의의 트리거가 프로젝트의 줄로
 * 복사되고 줄의 웹훅 · 스케줄러가 프로젝트의 스레드 세션을 여는지 잰다. 턴은 테이프(`tempRoot`)로 재생한다.
 *
 * ⚠ 9시 KST 는 00:00Z 다.
 */
const PR = "새 PR 을 읽고 요약해 줘";
const MORNING = "오늘 할 일을 정리해 줘";
const HIRED = new Date("2026-11-04T00:00:00.000Z");
const NOW = new Date("2026-11-05T03:00:00.000Z");

const TEMPLATES: ReadonlyArray<TriggerTemplate> = [
    { kind: "schedule", cron: "0 9 * * *", timezone: "Asia/Seoul", message: MORNING },
    { kind: "webhook", message: PR },
];

let temp: TempRoot;
let config: KernelConfig;
let system: KernelConfig;
let projectId = "";

beforeAll(async () =>
{
    temp = tempRoot("kernel-project-triggers-", [{ prompt: PR, result: "요약했어요." }, { prompt: MORNING, result: "정리했어요." }]);
    config = temp.config;
    system = systemKernel(config.tenantId, "hook", config);
    await ensureTenant(config);
    projectId = (await projectInLedger("출시", config, { now: HIRED })).id;
});

afterAll(() => temp.cleanup());

/** 에이전트 정의의 트리거를 든 에이전트 정의로 고용한 에이전트 하나를 세운다 */
const deployed = async (name: string, triggers: ReadonlyArray<TriggerTemplate> = TEMPLATES): Promise<{ readonly agentId: string; readonly instanceId: string; readonly definition: AgentConfig }> =>
{
    const definition: AgentConfig = { ...blankConfig(name), triggers };
    const agent = await createAgent(definition, config, HIRED);
    const instance = await hire(agent.id, { name }, config, HIRED);

    return { agentId: agent.id, instanceId: instance?.id ?? "", definition };
};

const rowsOf = async (instanceId: string) => (await projectTriggers(projectId, config))?.triggers.filter((row) => row.instanceId === instanceId) ?? [];

const signed = async (triggerId: string, webhookId: string, body: string, now = NOW) =>
{
    const secret = await projectTriggerSecret(projectId, triggerId, { rotate: false }, config);
    const timestamp = String(Math.floor(now.getTime() / 1000));

    return { headers: { id: webhookId, timestamp, signature: signHook(typeof secret === "object" ? secret.secret : "", webhookId, timestamp, body) }, body };
};

describe("프로젝트의 트리거", () =>
{
    it("에이전트를 프로젝트에 더하면 에이전트 정의의 트리거가 프로젝트의 트리거로 한 줄씩 복사된다", async () =>
    {
        const { instanceId } = await deployed("리뷰");

        await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);
        await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);

        expect(await rowsOf(instanceId)).toEqual([
            expect.objectContaining({ projectId, instanceId, kind: "schedule", cron: "0 9 * * *", timezone: "Asia/Seoul", message: MORNING, enabled: true, fromTemplate: true, agentName: "리뷰" }),
            expect.objectContaining({ projectId, instanceId, kind: "webhook", message: PR, enabled: true, fromTemplate: true }),
        ]);
    });

    it("에이전트 정의의 트리거를 고쳐도 이미 복사된 줄은 그대로다", async () =>
    {
        const { agentId, instanceId, definition } = await deployed("정리");

        await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);

        const before = await rowsOf(instanceId);

        await updateAgent(agentId, { ...definition, triggers: [{ kind: "webhook", message: "다른 말" }] }, undefined, config, NOW);

        expect(await rowsOf(instanceId)).toEqual(before);
        expect(before.map((row) => row.message)).toEqual([MORNING, PR]);
    });

    it("에이전트를 빼면 그 에이전트의 트리거 줄도 빠진다", async () =>
    {
        const { instanceId } = await deployed("빠질 이");
        const stays = await deployed("남을 이");

        await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);
        await inviteToProject(projectId, { type: "instance", instanceId: stays.instanceId }, config, HIRED);

        const project = await removeFromProject(projectId, { type: "instance", instanceId }, config);

        expect(project !== undefined && typeof project === "object" && project.invitees.some((row) => row.type === "instance" && row.instanceId === instanceId)).toBe(false);
        expect(await rowsOf(instanceId)).toEqual([]);
        expect(await rowsOf(stays.instanceId)).toHaveLength(2);
    });

    it("프로젝트의 웹훅은 그 줄의 에이전트를 그 줄의 말로 실행하고, 그 세션은 프로젝트의 「세션」 탭에 선다", async () =>
    {
        const { instanceId } = await deployed("웹훅 리뷰", [{ kind: "webhook", message: PR }]);

        await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);

        const [row] = await rowsOf(instanceId);
        const result = await receiveProjectHook(row?.id ?? "", await signed(row?.id ?? "", "msg_run", JSON.stringify({ pr: 42 })), system, NOW);

        expect(result).toMatchObject({ kind: "ran" });

        const ran = result.kind === "ran" ? result : undefined;

        await whenIdle(ran?.sessionId ?? "");

        expect(await config.store.getSession(config.tenantId, ran?.sessionId ?? "")).toMatchObject({ instanceId, projectId, threadId: ran?.threadId, header: { prompt: PR } });
        expect(await config.store.getSession(config.tenantId, ran?.sessionId ?? "")).not.toHaveProperty("openedBy");

        const post = (await channelFeed({ kind: "project", projectId }, config))?.posts.find((each) => each.id === ran?.threadId);

        expect(post).toMatchObject({ text: PR, author: { type: "instance", name: "웹훅 리뷰" } });
        expect(post?.threads).toEqual([expect.objectContaining({ sessionId: ran?.sessionId, instanceId, name: "웹훅 리뷰" })]);
        expect(post?.threads[0]?.lines).toBeUndefined();
    });

    it("트리거가 연 턴은 사람이 없는 턴이다: 그 말에 줄의 번호를 적고 보낸 이를 싣지 않는다", async () =>
    {
        const { instanceId } = await deployed("사람 없는 리뷰", [{ kind: "webhook", message: PR }]);

        await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);

        const [row] = await rowsOf(instanceId);
        const result = await receiveProjectHook(row?.id ?? "", await signed(row?.id ?? "", "msg_unattended", "{}"), system, NOW);
        const sessionId = result.kind === "ran" ? result.sessionId : "";

        await whenIdle(sessionId);

        const said = (await config.store.readEvents(sessionId)).flatMap((line) => (line.kind === "event" && line.event.kind === "user.said" ? [line.event] : []));

        expect(said).toHaveLength(1);
        expect(said[0]).toMatchObject({ text: PR, trigger: { id: row?.id } });
        expect(said[0]).not.toHaveProperty("by");
        expect(said.map(unattendedTurn)).toEqual([true]);
    });

    it("꺼 둔 줄의 웹훅은 409 다. 실행 한 줄을 먼저 잡아 같은 번호는 한 번만 실행한다", async () =>
    {
        const { instanceId } = await deployed("한 번만", [{ kind: "webhook", message: PR }]);

        await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);

        const [row] = await rowsOf(instanceId);
        const id = row?.id ?? "";

        expect(await changeProjectTrigger(projectId, id, { enabled: false }, config, NOW)).toMatchObject({ kind: "saved", trigger: { enabled: false } });
        expect(await receiveProjectHook(id, await signed(id, "msg_off", "{}"), system, NOW)).toEqual({ kind: "disabled" });
        expect(await receiveProjectHook(id, { ...(await signed(id, "msg_off", "{}")), body: "{\"forged\":true}" }, system, NOW)).toEqual({ kind: "rejected" });

        await changeProjectTrigger(projectId, id, { enabled: true }, config, NOW);

        const request = await signed(id, "msg_once", "{}");
        const results = await Promise.all([receiveProjectHook(id, request, system, NOW), receiveProjectHook(id, request, system, NOW)]);

        expect(results.map((each) => each.kind).sort()).toEqual(["duplicate", "ran"]);
        expect(await receiveProjectHook(id, request, system, NOW)).toEqual({ kind: "duplicate" });
        await Promise.all(results.map((each) => (each.kind === "ran" ? whenIdle(each.sessionId) : undefined)));
        expect((await config.store.listSessions(config.tenantId, { instanceId })).filter((session) => session.projectId === projectId)).toHaveLength(1);
    });

    it("보관한 에이전트의 줄은 서명이 맞아도 실행하지 않는다", async () =>
    {
        const { agentId, instanceId } = await deployed("보관할 이", [{ kind: "webhook", message: PR }]);

        await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);

        const [row] = await rowsOf(instanceId);
        const request = await signed(row?.id ?? "", "msg_archived", "{}");

        await archiveAgent(agentId, config, NOW);

        expect(await receiveProjectHook(row?.id ?? "", request, system, NOW)).toEqual({ kind: "inactive" });
    });

    it("프로젝트의 일정은 켜진 줄만 그 시각에 한 번 실행하고, 고친 일정을 읽지 못하면 고칠 곳을 알린다", async () =>
    {
        const { instanceId } = await deployed("아침", [{ kind: "schedule", cron: "0 9 * * *", timezone: "Asia/Seoul", message: MORNING }]);

        await inviteToProject(projectId, { type: "instance", instanceId }, config, HIRED);

        const [row] = await rowsOf(instanceId);
        const nine = new Date("2026-11-05T00:00:12.000Z");
        const ticks = await Promise.all([tickProjectTriggers(system, nine), tickProjectTriggers(system, nine)]);
        const mine = ticks.flat().filter((each) => each.triggerId === row?.id);

        expect(mine).toHaveLength(1);
        await whenIdle(mine[0]?.sessionId ?? "");
        expect(await config.store.getSession(config.tenantId, mine[0]?.sessionId ?? "")).toMatchObject({ instanceId, projectId, header: { prompt: MORNING } });
        expect(await changeProjectTrigger(projectId, row?.id ?? "", { cron: "0 9 * *" }, config, NOW)).toEqual({ kind: "invalid", issue: "bad_cron" });
        expect(await changeProjectTrigger(projectId, row?.id ?? "", { enabled: false }, config, NOW)).toMatchObject({ kind: "saved" });
        expect((await tickProjectTriggers(system, new Date("2026-11-06T00:00:12.000Z"))).filter((each) => each.triggerId === row?.id)).toEqual([]);
    });
});
