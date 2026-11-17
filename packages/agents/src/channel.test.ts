import { describe, expect, it } from "vitest";

import { channelAgents, coordinatedChannels, coordinatorOf, mentionOf, OWN_THREAD_LIMIT, replyOf, routeOf, threadOpenPlan, threadReplyOf, withoutMention } from "./channel";
import type { Team } from "./team";

const team = (id: string, members: ReadonlyArray<string>, lead?: string): Team => ({
    id,
    tenantId: "t",
    name: id,
    slug: id,
    createdAt: "2026-11-05T00:00:00.000Z",
    members: [{ type: "user", userId: "u-1", joinedAt: "2026-11-05T00:00:00.000Z" }, ...members.map((instanceId) => ({ type: "instance" as const, instanceId, joinedAt: "2026-11-05T00:00:00.000Z" }))],
    ...(lead === undefined ? {} : { leadInstanceId: lead }),
});

const researcher = { instanceId: "d-1", name: "리서처" };
const researcher2 = { instanceId: "d-2", name: "리서처 2" };
const writer = { instanceId: "d-3", name: "카피 라이터" };
const roster = [researcher, researcher2, writer];

describe("채널의 구성원과 코디네이터", () =>
{
    const teams = [team("콘텐츠", ["d-1", "d-3"], "d-3"), team("디자인", ["d-2", "d-1"])];

    it("팀 채널의 에이전트 구성원은 그 팀의 배포 팀원이고, 코디네이터는 팀장이다", () =>
    {
        expect(channelAgents({ kind: "team", teamId: "콘텐츠" }, teams)).toEqual(["d-1", "d-3"]);
        expect(coordinatorOf({ kind: "team", teamId: "콘텐츠" }, teams)).toBe("d-3");
        expect(coordinatorOf({ kind: "team", teamId: "디자인" }, teams)).toBeUndefined();
    });

    it("프로젝트 채널의 구성원은 참여한 모든 팀의 배포 · 초대받은 배포 · 코디네이터이고, 같은 배포는 한 번만 선다", () =>
    {
        const project = {
            teamIds: ["콘텐츠", "디자인"],
            invitees: [{ type: "instance" as const, instanceId: "d-9", invitedAt: "2026-11-05T00:00:00.000Z" }],
            coordinator: { type: "instance" as const, instanceId: "d-3" },
        };

        expect(channelAgents({ kind: "project", projectId: "p" }, teams, project)).toEqual(["d-1", "d-3", "d-2", "d-9"]);
        expect(coordinatorOf({ kind: "project", projectId: "p" }, teams, project)).toBe("d-3");
    });

    it("배포가 코디네이터인 채널은 팀장인 팀의 채널과 코디네이터인 프로젝트의 채널이다", () =>
    {
        const projects = [
            { id: "p-1", teamIds: ["콘텐츠"], invitees: [], coordinator: { type: "instance" as const, instanceId: "d-3" } },
            { id: "p-2", teamIds: ["콘텐츠"], invitees: [], coordinator: { type: "instance" as const, instanceId: "d-2" } },
        ];

        expect(coordinatedChannels("d-3", teams, projects)).toEqual([{ kind: "team", teamId: "콘텐츠" }, { kind: "project", projectId: "p-1" }]);
        expect(coordinatedChannels("d-1", teams, projects)).toEqual([]);
    });
});

describe("멘션", () =>
{
    it("먼저 호출한 구성원을 찾고, 같은 위치에서 둘이 맞으면 이름이 긴 쪽이다", () =>
    {
        expect(mentionOf("@카피 라이터 먼저, 그다음 @리서처", roster)).toBe(writer);
        expect(mentionOf("@리서처 2 에게 부탁해요", roster)).toBe(researcher2);
        expect(mentionOf("리서처 에게 부탁해요", roster)).toBeUndefined();
    });

    it("받는 이에게 넘기는 본문에서는 멘션 하나와 그 둘레의 빈칸을 빼고, 멘션만 적었으면 적은 그대로 넘긴다", () =>
    {
        expect(withoutMention("@리서처 README 의 오타를 고쳐 줘", "리서처")).toBe("README 의 오타를 고쳐 줘");
        expect(withoutMention("이것 좀 @리서처 봐 줘", "리서처")).toBe("이것 좀 봐 줘");
        expect(withoutMention("봐 줘 @리서처", "리서처")).toBe("봐 줘");
        expect(withoutMention(" @리서처 ", "리서처")).toBe("@리서처");
    });
});

describe("채널 본문의 말을 받는 이", () =>
{
    it("호출한 구성원이 코디네이터보다 앞서 받고, 그 에이전트에게는 멘션을 뺀 본문이 간다", () =>
    {
        expect(routeOf("@리서처 조사해 줘", { kind: "team", roster, coordinator: writer })).toEqual({ kind: "mentioned", agent: researcher, text: "조사해 줘" });
    });

    it("아무도 호출하지 않으면 팀 채널은 팀장, 프로젝트 채널은 프로젝트의 코디네이터가 받는다", () =>
    {
        expect(routeOf("조사해 줘", { kind: "team", roster, coordinator: writer })).toEqual({ kind: "coordinator", agent: writer, text: "조사해 줘" });
        expect(routeOf("조사해 줘", { kind: "project", roster, coordinator: researcher })).toEqual({ kind: "coordinator", agent: researcher, text: "조사해 줘" });
    });

    it("코디네이터가 없으면 아무도 받지 않는다. 배포 없는 세션으로 받지 않는다", () =>
    {
        expect(routeOf("조사해 줘", { kind: "project", roster })).toEqual({ kind: "nobody" });
        expect(routeOf("조사해 줘", { kind: "team", roster })).toEqual({ kind: "nobody" });
    });

    it("사람을 멘션한 말은 받는 이를 바꾸지 않는다", () =>
    {
        expect(routeOf("@felix 이것 좀 봐 줘", { kind: "team", roster, coordinator: writer })).toEqual({ kind: "coordinator", agent: writer, text: "@felix 이것 좀 봐 줘" });
        expect(routeOf("@felix 이것 좀 봐 줘", { kind: "team", roster })).toEqual({ kind: "nobody" });
    });

    it("구성원이 아닌 이름을 호출하면 호출하지 않은 것과 같다", () =>
    {
        expect(routeOf("@모르는이 조사해 줘", { kind: "team", roster: [researcher], coordinator: researcher }).kind).toBe("coordinator");
    });

    it("본문에서 코디네이터를 멘션하면 멘션 없는 말처럼 코디네이터가 받고(10c-5), 넘기는 본문에서 멘션을 뺀다", () =>
    {
        expect(routeOf("@카피 라이터 이번 주 일을 정리해 줘", { kind: "team", roster, coordinator: writer })).toEqual({ kind: "coordinator", agent: writer, text: "이번 주 일을 정리해 줘" });
    });
});

describe("스레드의 답을 받는 이", () =>
{
    const sessions = [{ sessionId: "s-1", instanceId: "d-3" }, { sessionId: "s-2", instanceId: "d-1" }];

    it("스레드에 세션이 있는 에이전트를 멘션하면 그 세션을 잇는다. 세션은 (스레드, 에이전트)마다 하나다", () =>
    {
        expect(replyOf("@카피 라이터 더 짧게", roster, sessions)).toEqual({ kind: "continue", sessionId: "s-1", text: "더 짧게" });
    });

    it("스레드에 세션이 없는 에이전트를 멘션하면 그 에이전트의 세션을 새로 연다", () =>
    {
        expect(replyOf("@리서처 2 그림도 찾아 줘", roster, sessions)).toEqual({ kind: "start", agent: researcher2, text: "그림도 찾아 줘" });
    });

    it("아무도 호출하지 않으면 마지막으로 호출한 세션을 잇고, 세션이 없으면 아무도 받지 않는다", () =>
    {
        expect(replyOf("고마워요", roster, sessions)).toEqual({ kind: "continue", sessionId: "s-2", text: "고마워요" });
        expect(replyOf("고마워요", roster, [])).toEqual({ kind: "nobody" });
    });
});

describe("스레드의 답을 받는 이와 코디네이터의 채널 세션(10c-5)", () =>
{
    // ⚠ 코디네이터(카피 라이터)는 스레드에 세션이 없고, 그 스레드에서 받은 말은 채널 세션(s-channel)에 있다. 연 턴에 그 세션이 선다
    const sessions = [{ sessionId: "s-channel", instanceId: "d-3" }, { sessionId: "s-2", instanceId: "d-1" }];

    it("스레드에서 코디네이터를 멘션하면 그 스레드의 세션이 아니라 코디네이터의 채널 세션으로 가고, 넘기는 본문에서 멘션을 뺀다", () =>
    {
        expect(threadReplyOf("@카피 라이터 정리해 줘", roster, sessions, writer)).toEqual({ kind: "coordinator", agent: writer, text: "정리해 줘" });
        expect(threadReplyOf("@카피 라이터 정리해 줘", roster, [], writer)).toEqual({ kind: "coordinator", agent: writer, text: "정리해 줘" });
    });

    it("아무도 호출하지 않았는데 그 스레드에서 마지막으로 호출한 이가 코디네이터면 코디네이터의 채널 세션으로 간다", () =>
    {
        expect(threadReplyOf("고마워요", roster, sessions.slice(0, 1), writer)).toEqual({ kind: "coordinator", agent: writer, text: "고마워요" });
    });

    it("다른 구성원을 멘션하거나 마지막으로 호출한 이가 다른 구성원이면 지금처럼 (스레드, 에이전트) 세션을 잇거나 연다", () =>
    {
        expect(threadReplyOf("고마워요", roster, sessions, writer)).toEqual({ kind: "continue", sessionId: "s-2", text: "고마워요" });
        expect(threadReplyOf("@리서처 2 그림도 찾아 줘", roster, sessions, writer)).toEqual({ kind: "start", agent: researcher2, text: "그림도 찾아 줘" });
        expect(threadReplyOf("고마워요", roster, [], writer)).toEqual({ kind: "nobody" });
    });

    it("코디네이터가 없는 채널은 지금의 규칙 그대로다", () =>
    {
        expect(threadReplyOf("@카피 라이터 정리해 줘", roster, sessions)).toEqual({ kind: "continue", sessionId: "s-channel", text: "정리해 줘" });
    });

    it("코디네이터의 자기 스레드에 사람이 답하면 그 스레드 세션이 받는다. 채널 세션으로 가지 않는다", () =>
    {
        // ⚠ 코디네이터가 thread.open 을 맡을 이 없이 호출해 연 스레드다. 그 세션에는 `own` 이 선다
        const own = [{ sessionId: "s-own", instanceId: "d-3", own: true }];

        expect(threadReplyOf("고마워요", roster, own, writer)).toEqual({ kind: "continue", sessionId: "s-own", text: "고마워요" });
        expect(threadReplyOf("@카피 라이터 정리해 줘", roster, own, writer)).toEqual({ kind: "continue", sessionId: "s-own", text: "정리해 줘" });
        expect(threadReplyOf("@리서처 그림도 찾아 줘", roster, own, writer)).toEqual({ kind: "start", agent: researcher, text: "그림도 찾아 줘" });
    });
});

describe("스레드를 여는 thread.open 의 판정(2026-11-11)", () =>
{
    it("DM 의 에이전트가 thread.open 을 맡을 이 없이 호출하면 자기 스레드를 연다", () =>
    {
        expect(threadOpenPlan({ seat: "dm", member: false, channel: false, byPerson: true, openOwn: 0 })).toEqual({ kind: "own" });
    });

    it("코디네이터가 채널 세션에서 thread.open 을 맡을 이 없이 호출하면 자기 스레드를 연다", () =>
    {
        expect(threadOpenPlan({ seat: "channel", member: false, channel: false, byPerson: true, openOwn: 0 })).toEqual({ kind: "own" });
    });

    it("채널에서 맡을 이를 주면 지금처럼 그 팀원에게 맡긴다. 시스템이 실행한 턴에서도 맡길 수 있다", () =>
    {
        expect(threadOpenPlan({ seat: "channel", member: true, channel: false, byPerson: true, openOwn: 0 })).toEqual({ kind: "delegate" });
        expect(threadOpenPlan({ seat: "channel", member: true, channel: true, byPerson: false, openOwn: 0 })).toEqual({ kind: "delegate" });
    });

    it("DM 에서 채널 없이 맡을 이만 주면 거절한다 — DM 의 스레드는 그 에이전트 자신의 것이다", () =>
    {
        expect(threadOpenPlan({ seat: "dm", member: true, channel: false, byPerson: true, openOwn: 0 })).toEqual({ kind: "refused", reason: "dm-member" });
    });

    it("DM 에서 채널과 맡을 이를 함께 주면 그 채널의 팀원에게 맡긴다 — DM 에서 받은 일을 팀에 넘기는 길이다", () =>
    {
        expect(threadOpenPlan({ seat: "dm", member: true, channel: true, byPerson: true, openOwn: 0 })).toEqual({ kind: "delegate" });
    });

    it("DM 에서 맡을 이 없이 채널만 주면 거절한다 — 자기 스레드는 그 DM 에 선다", () =>
    {
        expect(threadOpenPlan({ seat: "dm", member: false, channel: true, byPerson: true, openOwn: 0 })).toEqual({ kind: "refused", reason: "dm-channel" });
    });

    it("시스템이 실행한 턴에서는 맡을 이 없는 thread.open 을 거절한다. DM 도 채널도 같다 — 스레드 끝 → 실행하기 → 새 스레드의 고리가 사람 없이 실행되지 않는다", () =>
    {
        expect(threadOpenPlan({ seat: "dm", member: false, channel: false, byPerson: false, openOwn: 0 })).toEqual({ kind: "refused", reason: "woken" });
        expect(threadOpenPlan({ seat: "channel", member: false, channel: false, byPerson: false, openOwn: 0 })).toEqual({ kind: "refused", reason: "woken" });
    });

    it("끝나지 않은 자기 스레드가 상한에 닿으면 자기 스레드를 거절한다. 맡기기는 그 수와 상관없다", () =>
    {
        expect(OWN_THREAD_LIMIT).toBe(3);
        expect(threadOpenPlan({ seat: "dm", member: false, channel: false, byPerson: true, openOwn: OWN_THREAD_LIMIT - 1 })).toEqual({ kind: "own" });
        expect(threadOpenPlan({ seat: "dm", member: false, channel: false, byPerson: true, openOwn: OWN_THREAD_LIMIT })).toEqual({ kind: "refused", reason: "limit" });
        expect(threadOpenPlan({ seat: "channel", member: false, channel: false, byPerson: true, openOwn: OWN_THREAD_LIMIT })).toEqual({ kind: "refused", reason: "limit" });
        expect(threadOpenPlan({ seat: "channel", member: true, channel: false, byPerson: true, openOwn: OWN_THREAD_LIMIT })).toEqual({ kind: "delegate" });
        expect(threadOpenPlan({ seat: "dm", member: true, channel: true, byPerson: true, openOwn: OWN_THREAD_LIMIT + 2 })).toEqual({ kind: "delegate" });
    });
});
