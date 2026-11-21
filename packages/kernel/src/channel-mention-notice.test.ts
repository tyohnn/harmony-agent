import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { postToChannel, replyInThread } from "./channels";
import { kernelFor, systemKernel, type KernelConfig } from "./config";
import { listInbox, postToInbox, readNotification } from "./inbox";
import { createAgent, hire } from "./instances";
import { inviteToProject } from "./projects";
import { projectInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 채널에서 사람을 멘션한 말의 알림(2026-11-09). 같은 조직의 사람 둘(소유자 「나」와 구성원 「동료」 이서연)이 「나」가 만든 공개 프로젝트 「마케팅」에
 * 함께 참여하고, 「나」가 본문 · 스레드 답글에서 동료를 호출한다. 동료는 비공개 프로젝트 「인수 준비」에는 참여하지 않았다.
 * ⚠ 사람은 프로젝트에 더하지 않으므로(2026-11-17) 동료의 참여는 DB 에 바로 적는다. 그 전에 초대받은 사람의 줄이 그렇게 남아 있다. 누구를 호출한 것인지는 도메인(`mention-notice.ts`)이 정하고, 여기서는 받은편지함까지 잇는다.
 */
const TODAY = "오늘 할 일을 정리해 줘";
const FOLLOW_UP = `@${COLLEAGUE_USER.name} 이것도 봐 주세요`;

const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;
const cast = { project: "", secret: "", copy: "" };

const mentionsTo = async (config: KernelConfig, messageId: string): Promise<ReadonlyArray<unknown>> =>
    (await listInbox(config)).filter((notice) => notice.source.type === "channel_mention" && notice.source.messageId === messageId);

beforeAll(async () =>
{
    temp = tempRoot("kernel-mention-notice-", [{ prompt: TODAY, result: "정리했어요." }, { prompt: FOLLOW_UP, result: "볼게요." }]);
    me = temp.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);

    const agent = await createAgent(blankConfig("카피"), me);

    cast.copy = (await hire(agent.id, { name: "카피" }, me))?.id ?? "";
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    cast.project = (await projectInLedger("마케팅", me)).id;
    cast.secret = (await projectInLedger("인수 준비", me, { visibility: "private" })).id;
    await me.store.inviteToProject(me.tenantId, cast.project, { type: "user", userId: COLLEAGUE_USER.id }, new Date().toISOString());
    await inviteToProject(cast.project, { type: "instance", instanceId: cast.copy }, me);
});

afterAll(() => temp.cleanup());

describe("채널 멘션의 알림", () =>
{
    it("채널 본문에서 사람을 호출하면 그 사람의 받은편지함에만 알림이 서고 스레드로 가는 자리를 싣는다", async () =>
    {
        const posted = await postToChannel({ kind: "project", projectId: cast.project }, { text: `@${COLLEAGUE_USER.name} 보고서 초안 봐 주세요` }, me);
        const id = posted.kind === "posted" ? posted.id : "";
        const [notice] = await listInbox(colleague);

        expect(notice).toMatchObject({
            title: "김지수 님이 #마케팅에서 호출했어요",
            body: `@${COLLEAGUE_USER.name} 보고서 초안 봐 주세요`,
            recipient: COLLEAGUE_USER.id,
            source: { type: "channel_mention", channel: { kind: "project", projectId: cast.project }, messageId: id, by: { userId: me.principal.kind === "person" ? me.principal.userId : "" } },
        });
        expect(notice?.readAt).toBeUndefined();
    });

    it("스레드 답글에서 호출한 사람에게도 알림이 간다", async () =>
    {
        const posted = await postToChannel({ kind: "project", projectId: cast.project }, { text: `@카피 ${TODAY}` }, me);
        const root = posted.kind === "posted" ? posted.id : "";

        expect(await mentionsTo(colleague, root)).toEqual([]);
        expect((await replyInThread(root, { text: FOLLOW_UP }, me)).kind).toBe("continued");
        expect(await mentionsTo(colleague, root)).toHaveLength(1);
    });

    it("받는 사람이 정해진 알림은 다른 사람의 받은편지함에 서지 않는다. 조직의 소유자도 마찬가지다", async () =>
    {
        const posted = await postToChannel({ kind: "project", projectId: cast.project }, { text: `@${COLLEAGUE_USER.name} 내일 회의 자료요` }, me);
        const id = posted.kind === "posted" ? posted.id : "";

        expect(await mentionsTo(colleague, id)).toHaveLength(1);
        expect(await mentionsTo(me, id)).toEqual([]);
    });

    it("한 사람이 읽어도 다른 사람에게는 읽지 않은 알림으로 남는다", async () =>
    {
        const posted = await postToInbox({ title: "카드를 끝냈어요" }, { type: "app_actor", appId: "sample-todo", appName: "할 일 카드" }, me);
        const id = posted.ok ? posted.notification.id : "";

        expect(await readNotification(id, me)).toMatchObject({ id });
        expect((await listInbox(me, { unread: true })).map((notice) => notice.id)).not.toContain(id);
        expect((await listInbox(colleague, { unread: true })).map((notice) => notice.id)).toContain(id);
    });

    it("받는 사람이 그 비공개 채널의 구성원이 아니면 호출해도 알림이 서지 않는다", async () =>
    {
        const posted = await postToChannel({ kind: "project", projectId: cast.secret }, { text: `@${COLLEAGUE_USER.name} 계약서 검토해 주세요` }, me);
        const id = posted.kind === "posted" ? posted.id : "";

        expect(posted.kind).toBe("posted");
        expect(await mentionsTo(colleague, id)).toEqual([]);
    });

    it("받는 사람이 정해진 알림은 시스템으로 읽어도 서지 않는다", async () =>
    {
        const posted = await postToChannel({ kind: "project", projectId: cast.project }, { text: `@${COLLEAGUE_USER.name} 시스템은 몰라야 해요` }, me);
        const id = posted.kind === "posted" ? posted.id : "";

        expect(await mentionsTo(colleague, id)).toHaveLength(1);
        expect(await mentionsTo(systemKernel(me.tenantId, "channel", me), id)).toEqual([]);
    });

    it("알림을 올리지 못해도 메시지는 남고 보내기는 성공이다", async () =>
    {
        const broken: KernelConfig = { ...me, store: { ...me.store, addNotification: () => Promise.reject(new Error("DB 가 받지 않아요")) } };
        const posted = await postToChannel({ kind: "project", projectId: cast.project }, { text: `@${COLLEAGUE_USER.name} 알림이 막혀도 남아요` }, broken);
        const id = posted.kind === "posted" ? posted.id : "";

        expect(posted.kind).toBe("posted");
        expect((await me.store.getChannelMessage(me.tenantId, id))?.text).toBe(`@${COLLEAGUE_USER.name} 알림이 막혀도 남아요`);
        expect(await mentionsTo(colleague, id)).toEqual([]);
    });
});
