import { expect, it } from "vitest";

import type { RecordingHeader } from "@os-playground/session";

import { coordinatorIn, makerIn, projectIn } from "./contract-fixtures";
import { blankConfig } from "./definition";
import type { Store } from "./store";
import type { Actor } from "./roster";

/**
 * DB 계약 가운데 채널의 메시지와 스레드 세션(10b). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ DB 는 채널이 그 테넌트의 팀 · 프로젝트인지와 쓴 이가 그 조직의 사람 · 고용한 에이전트인지만 지킨다. 누가 받는지는 도메인의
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
        const team = await projectIn(store, a, "콘텐츠");
        const other = await projectIn(store, a, "디자인");
        const project = await store.createProject(a, { createdBy: await makerIn(store, a), id: id(), name: "캠페인", createdAt: at(0), pinned: false, coordinator: await coordinatorIn(store, a) });
        const channel = { kind: "project", projectId: team.id } as const;
        const first = await store.addChannelMessage(a, { id: id(), channel, author: me, text: "첫 메시지", at: at(1) });

        await store.addChannelMessage(a, { id: id(), channel, author: me, text: "둘째 말", at: at(2) });
        await store.addChannelMessage(a, { id: id(), channel: { kind: "project", projectId: project?.id ?? "" }, author: me, text: "프로젝트에 한 말", at: at(3) });

        expect(first).toMatchObject({ tenantId: a, channel, author: me, text: "첫 메시지", at: at(1) });
        expect((await store.listChannelMessages(a, channel)).map((message) => message.text)).toEqual(["첫 메시지", "둘째 말"]);
        expect((await store.listChannelMessages(a, { kind: "project", projectId: project?.id ?? "" })).map((message) => message.text)).toEqual(["프로젝트에 한 말"]);
        expect(await store.listChannelMessages(a, { kind: "project", projectId: other.id })).toEqual([]);
        expect(await store.getChannelMessage(a, first?.id ?? "")).toEqual(first);
        expect(await store.getChannelMessage(b, first?.id ?? "")).toBeUndefined();
        expect(await store.listChannelMessages(b, channel)).toEqual([]);
    });

    it("없는 프로젝트 · 다른 테넌트의 채널, 조직 밖의 쓴 이로는 메시지를 남기지 않는다", async () =>
    {
        const store = await ready();
        const me = await person(store, a);
        const stranger = await person(store, b);
        const team = await projectIn(store, a, "콘텐츠");

        expect(await store.addChannelMessage(a, { id: id(), channel: { kind: "project", projectId: id() }, author: me, text: "없는 팀", at: at(1) })).toBeUndefined();
        expect(await store.addChannelMessage(a, { id: id(), channel: { kind: "project", projectId: id() }, author: me, text: "없는 프로젝트", at: at(1) })).toBeUndefined();
        expect(await store.addChannelMessage(b, { id: id(), channel: { kind: "project", projectId: team.id }, author: stranger, text: "남의 팀", at: at(1) })).toBeUndefined();
        expect(await store.addChannelMessage(a, { id: id(), channel: { kind: "project", projectId: team.id }, author: stranger, text: "조직 밖의 이", at: at(1) })).toBeUndefined();
        expect(await store.listChannelMessages(a, { kind: "project", projectId: team.id })).toEqual([]);
    });
};
