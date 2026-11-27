import { afterAll, beforeAll, describe, expect, it } from "vitest";

// ⚠ 시스템 도구 목록을 먼저 읽는다. 다른 커널 모듈을 먼저 읽으면 도구 묶음 사이의 고리가 덜 선 채 읽힌다
import { SYSTEM_TOOLS } from "./index";
import { COLLEAGUE_USER } from "../auth/seed";
import { kernelFor, LOCAL_USER, type KernelConfig } from "../config";
import { signHook } from "../hooks";
import { openBoard } from "../testing/board";
import { hireInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { installWorkflowLauncher } from "../workflow/execute";
import { deployProjectWorkflow } from "../workflow/projects";
import { projectWorkflowHookSecret, receiveWorkflowHook } from "../workflow/triggers";
import type { ToolCaller, ToolOutcome } from "./registry";

/**
 * 웹훅의 주소와 비밀의 시나리오(2026-11-27). 도구는 주소만 주고, 비밀은 프로젝트를 만든 사람이 창의 창구에서만 꺼낸다(세션 기록에 남지 않게).
 *
 * 조직: 소유자 「나」(프로젝트를 만든 사람)와 구성원 「동료」.
 */
let temp: TempRoot;
let me: KernelConfig;

const ME = { userId: LOCAL_USER.id, name: LOCAL_USER.name };

const SOURCE = `import { defineWorkflow, webhook } from "@harmony/workflow";

export default defineWorkflow({
    name: "도구로 받기",
    triggers: [webhook()],
    async run(ctx)
    {
        return ctx.input;
    },
});
`;

const signed = (secret: string, id: string, body: string, now: Date) =>
{
    const timestamp = String(Math.floor(now.getTime() / 1000));

    return { headers: { id, timestamp, signature: signHook(secret, id, timestamp, body) }, body };
};

const deployed = async (projectId: string, source: string): Promise<string> =>
{
    const outcome = await deployProjectWorkflow(projectId, source, ME.userId, me);

    return outcome.kind === "ok" ? outcome.workflow.id : "";
};

const callWebhook = async (input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === "workflow.webhook");
    if (tool === undefined)
    {
        throw new Error("workflow.webhook 가 없다");
    }

    return tool.call(input, caller, me);
};

beforeAll(async () =>
{
    installWorkflowLauncher(async () => undefined);
    temp = tempRoot("kernel-workflow-hook-tool-");
    me = temp.config;
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
});

afterAll(() =>
{
    installWorkflowLauncher(undefined);
    temp.cleanup();
});

describe("웹훅 주소와 비밀", () =>
{
    it("workflow.webhook 은 웹훅 주소 · 신호 주소와 비밀이 있는지만 주고 비밀은 싣지 않으며, webhook() 이 없는 워크플로에는 신호 주소만 준다", async () =>
    {
        const mine = await openBoard(me, "웹훅 도구", { coordinator: await hireInLedger(me, "웹훅 코디네이터"), invitees: [] }, ME);
        const flow = await deployed(mine.scope.projectId, SOURCE);
        await deployed(mine.scope.projectId, SOURCE.replace("도구로 받기", "일정만").replace("webhook()", ""));

        expect(await callWebhook({ workflow: "도구로 받기" }, mine.channel)).toEqual({ ok: true, data: {
            workflow: "도구로 받기",
            url: expect.stringMatching(new RegExp(`/api/workflows/${flow}/hooks$`)),
            signalUrl: expect.stringMatching(new RegExp(`/api/workflows/${flow}/runs/\\{runId\\}/signals/\\{name\\}$`)),
            secretReady: false,
        } });

        await projectWorkflowHookSecret(mine.scope.projectId, flow, { rotate: false }, me);
        const after = await callWebhook({ workflow: "도구로 받기" }, mine.channel);

        expect(after).toMatchObject({ ok: true, data: { secretReady: true } });
        expect(JSON.stringify(after)).not.toContain("whsec_");
        const scheduleOnly = await callWebhook({ workflow: "일정만" }, mine.channel);

        expect(scheduleOnly).toMatchObject({ ok: true, data: { workflow: "일정만", signalUrl: expect.stringContaining("/signals/{name}") } });
        expect(scheduleOnly.ok && "url" in scheduleOnly.data).toBe(false);
    });

    it("비밀은 프로젝트를 만든 사람에게만 주고(다시 불러도 같은 비밀), 다른 조직원에게는 주지 않으며, rotate 면 옛 비밀로 서명한 요청을 받지 않는다", async () =>
    {
        const mine = await openBoard(me, "웹훅 비밀", { coordinator: await hireInLedger(me, "비밀 코디네이터"), invitees: [] }, ME);
        const flow = await deployed(mine.scope.projectId, SOURCE);
        const colleague = kernelFor(me.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, me);

        const first = await projectWorkflowHookSecret(mine.scope.projectId, flow, { rotate: false }, me);

        expect(first).toEqual({ secret: expect.stringMatching(/^whsec_/) });
        expect(await projectWorkflowHookSecret(mine.scope.projectId, flow, { rotate: false }, me)).toEqual(first);
        expect(typeof await projectWorkflowHookSecret(mine.scope.projectId, flow, { rotate: false }, colleague)).toBe("string");
        expect(await projectWorkflowHookSecret(crypto.randomUUID(), flow, { rotate: false }, me)).toBe("missing");

        const old = typeof first === "string" ? "" : first.secret;
        const rotated = await projectWorkflowHookSecret(mine.scope.projectId, flow, { rotate: true }, me);
        const now = new Date();

        expect(rotated).not.toEqual(first);
        expect(await receiveWorkflowHook(flow, signed(old, "msg_1", "{}", now), me, now)).toEqual({ kind: "rejected" });
        expect((await receiveWorkflowHook(flow, signed(typeof rotated === "string" ? "" : rotated.secret, "msg_1", "{}", now), me, now)).kind).toBe("ran");
    });
});
