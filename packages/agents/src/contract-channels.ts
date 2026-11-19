import { expect, it } from "vitest";

import type { RecordingHeader } from "@os-playground/session";

import { coordinatorIn, makerIn } from "./contract-fixtures";
import { blankConfig } from "./definition";
import type { Store } from "./store";
import type { Actor } from "./team";

/**
 * DB 계약 가운데 채널의 메시지와 스레드 세션(10b). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 채널이 그 테넌트의 팀 · 프로젝트인지와 쓴 이가 그 조직의 사람 · 배포된 에이전트인지만 지킨다. 누가 받는지는 도메인의
 *    `routeOf` · `replyOf` 가 정하고, 커널이 그 결과대로 세션을 연다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-05T03:${String(minute).padStart(2, "0")}:00.000Z`;

const header = (prompt: string): RecordingHeader => ({ kind: "header", version: 1, prompt, model: "claude-opus-5-5", recordedAt: at(0), sdkVersion: "0.3.318", mode: "replay" });

export const channelContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    /** 조직에 사람 하나를 세우고 그 사람을 돌려준다 */
    const person = async (store: Store, tenantId: string): Promise<Actor> => ({ type: "user", userId: (await store.ensureMember(tenantId, { userId: id(), role: "member", name: "나" })).userId });

    it("채널 메시지는 그 채널에만 남긴 차례대로 쌓이고, 다른 테넌트에는 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const me = await person(store, a);
        const team = await store.createTeam(a, { id: id(), name: "콘텐츠", createdAt: at(0) });
        const other = await store.createTeam(a, { id: id(), name: "디자인", createdAt: at(0) });
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "캠페인", createdAt: at(0), pinned: false, teamIds: [team.id], originTeamId: team.id, coordinator: await coordinatorIn(store, a) });
        const channel = { kind: "team", teamId: team.id } as const;
        const first = await store.addChannelMessage(a, { id: id(), channel, author: me, text: "첫 메시지", at: at(1) });

        await store.addChannelMessage(a, { id: id(), channel, author: me, text: "둘째 말", at: at(2) });
        await store.addChannelMessage(a, { id: id(), channel: { kind: "project", projectId: project?.id ?? "" }, author: me, text: "프로젝트에 한 말", at: at(3) });

        expect(first).toMatchObject({ tenantId: a, channel, author: me, text: "첫 메시지", at: at(1) });
        expect((await store.listChannelMessages(a, channel)).map((message) => message.text)).toEqual(["첫 메시지", "둘째 말"]);
        expect((await store.listChannelMessages(a, { kind: "project", projectId: project?.id ?? "" })).map((message) => message.text)).toEqual(["프로젝트에 한 말"]);
        expect(await store.listChannelMessages(a, { kind: "team", teamId: other.id })).toEqual([]);
        expect(await store.getChannelMessage(a, first?.id ?? "")).toEqual(first);
        expect(await store.getChannelMessage(b, first?.id ?? "")).toBeUndefined();
        expect(await store.listChannelMessages(b, channel)).toEqual([]);
    });

    it("없는 팀이나 프로젝트 · 다른 테넌트의 채널, 조직 밖의 쓴 이로는 메시지를 남기지 않는다", async () =>
    {
        const store = await ready();
        const me = await person(store, a);
        const stranger = await person(store, b);
        const team = await store.createTeam(a, { id: id(), name: "콘텐츠", createdAt: at(0) });

        expect(await store.addChannelMessage(a, { id: id(), channel: { kind: "team", teamId: id() }, author: me, text: "없는 팀", at: at(1) })).toBeUndefined();
        expect(await store.addChannelMessage(a, { id: id(), channel: { kind: "project", projectId: id() }, author: me, text: "없는 프로젝트", at: at(1) })).toBeUndefined();
        expect(await store.addChannelMessage(b, { id: id(), channel: { kind: "team", teamId: team.id }, author: stranger, text: "남의 팀", at: at(1) })).toBeUndefined();
        expect(await store.addChannelMessage(a, { id: id(), channel: { kind: "team", teamId: team.id }, author: stranger, text: "조직 밖의 이", at: at(1) })).toBeUndefined();
        expect(await store.listChannelMessages(a, { kind: "team", teamId: team.id })).toEqual([]);
    });

    it("스레드 세션은 뿌리 메시지를 가리키고, 뿌리 메시지들로 세션을 좁힐 수 있다", async () =>
    {
        const store = await ready();
        const me = await person(store, a);
        const team = await store.createTeam(a, { id: id(), name: "콘텐츠", createdAt: at(0) });
        const agent = await store.createAgent(a, { id: id(), config: blankConfig("리서처"), now: at(0) });
        const memory = await store.createMemoryStore(a, { id: id(), name: "리서처", createdAt: at(0) });
        const instanceId = (await store.hire(a, { id: id(), agentId: agent.id, name: "리서처", home: "/homes/r", memoryStoreId: memory.id, hiredAt: at(0) }))?.id;
        const channel = { kind: "team", teamId: team.id } as const;
        const root = await store.addChannelMessage(a, { id: id(), channel, author: me, text: "조사해 줘", at: at(1) });
        const quiet = await store.addChannelMessage(a, { id: id(), channel, author: me, text: "아무도 받지 않은 말", at: at(2) });
        const thread = await store.createSession({ id: id(), tenantId: a, header: header("조사해 줘"), createdAt: at(1), threadId: root?.id ?? "", ...(instanceId === undefined ? {} : { instanceId }) });

        await store.createSession({ id: id(), tenantId: a, header: header("혼자 연 세션"), createdAt: at(3) });

        expect(await store.getSession(a, thread.id)).toMatchObject({ threadId: root?.id, instanceId });
        expect((await store.listSessions(a, { threadIds: [root?.id ?? "", quiet?.id ?? ""] })).map((session) => session.id)).toEqual([thread.id]);
        expect(await store.listSessions(a, { threadIds: [] })).toEqual([]);
        expect(await store.listSessions(b, { threadIds: [root?.id ?? ""] })).toEqual([]);
    });

    it("스레드를 끝남으로 적으면 그 뿌리 메시지의 끝남(때 · 끝낸 이 · 결과)이 읽히고, 다시 끝내면 마지막 기록으로 바뀌며, 다시 열면 삭제된다", async () =>
    {
        const store = await ready();
        const me = await person(store, a);
        const team = await store.createTeam(a, { id: id(), name: "콘텐츠", createdAt: at(0) });
        const agent = await store.createAgent(a, { id: id(), config: blankConfig("리서처"), now: at(0) });
        const memory = await store.createMemoryStore(a, { id: id(), name: "리서처", createdAt: at(0) });
        const instanceId = (await store.hire(a, { id: id(), agentId: agent.id, name: "리서처", home: "/homes/r", memoryStoreId: memory.id, hiredAt: at(0) }))?.id ?? "";
        const channel = { kind: "team", teamId: team.id } as const;
        const root = await store.addChannelMessage(a, { id: id(), channel, author: me, text: "조사해 줘", at: at(1) });
        const open = await store.addChannelMessage(a, { id: id(), channel, author: me, text: "아직 실행되는 일", at: at(2) });
        const messageId = root?.id ?? "";
        const byAgent = await store.closeThread(a, { messageId, at: at(3), by: { type: "instance", instanceId }, result: "근거 셋을 정리했어요" });

        expect(byAgent).toEqual({ tenantId: a, messageId, at: at(3), by: { type: "instance", instanceId }, result: "근거 셋을 정리했어요" });
        expect(await store.listThreadClosures(a, [messageId, open?.id ?? ""])).toEqual([byAgent]);

        const byPerson = await store.closeThread(a, { messageId, at: at(4), by: me, result: "" });

        expect(await store.listThreadClosures(a, [messageId])).toEqual([byPerson]);
        expect(await store.reopenThread(a, messageId)).toBe(true);
        expect(await store.listThreadClosures(a, [messageId])).toEqual([]);
        expect(await store.reopenThread(a, messageId)).toBe(false);
    });

    it("없는 메시지 · 다른 테넌트의 메시지 · 조직 밖의 끝낸 이로는 스레드를 끝내지 못하고, 다른 테넌트에서는 끝남이 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const me = await person(store, a);
        const stranger = await person(store, b);
        const team = await store.createTeam(a, { id: id(), name: "콘텐츠", createdAt: at(0) });
        const root = await store.addChannelMessage(a, { id: id(), channel: { kind: "team", teamId: team.id }, author: me, text: "조사해 줘", at: at(1) });
        const messageId = root?.id ?? "";

        expect(await store.closeThread(a, { messageId: id(), at: at(2), by: me, result: "" })).toBeUndefined();
        expect(await store.closeThread(b, { messageId, at: at(2), by: stranger, result: "" })).toBeUndefined();
        expect(await store.closeThread(a, { messageId, at: at(2), by: stranger, result: "" })).toBeUndefined();
        expect(await store.closeThread(a, { messageId, at: at(2), by: me, result: "" })).toMatchObject({ messageId });
        expect(await store.listThreadClosures(b, [messageId])).toEqual([]);
        expect(await store.reopenThread(b, messageId)).toBe(false);
        expect(await store.listThreadClosures(a, [messageId])).toHaveLength(1);
    });
};
