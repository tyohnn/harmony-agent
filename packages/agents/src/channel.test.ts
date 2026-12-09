import { describe, expect, it } from "vitest";

import { channelAgents, coordinatedChannels, coordinatorOf, decodeChannel, mentionOf, OWN_THREAD_LIMIT, ownOpenSessions, replyOf, routeOf, sameChannel, threadOpenPlan, threadReplyOf, withoutMention, type ChannelScope } from "./channel";

const AT = "2026-11-05T00:00:00.000Z";

const researcher = { instanceId: "d-1", name: "리서처" };
const researcher2 = { instanceId: "d-2", name: "리서처 2" };
const writer = { instanceId: "d-3", name: "카피 라이터" };
const roster = [researcher, researcher2, writer];

describe("채널의 구성원과 코디네이터", () =>
{
    it("프로젝트 채널의 구성원은 더한 고용한 에이전트 · 코디네이터이고, 같은 에이전트는 한 번만 선다", () =>
    {
        const project = {
            invitees: [{ type: "instance" as const, instanceId: "d-1", invitedAt: AT }, { type: "user" as const, userId: "u-1", invitedAt: AT }, { type: "instance" as const, instanceId: "d-3", invitedAt: AT }],
            coordinator: { type: "instance" as const, instanceId: "d-3" },
        };

        expect(channelAgents(project)).toEqual(["d-1", "d-3"]);
        expect(coordinatorOf(project)).toBe("d-3");
        expect(channelAgents(undefined)).toEqual([]);
    });

    it("고용한 에이전트가 코디네이터인 채널은 코디네이터인 프로젝트의 채널이다", () =>
    {
        const projects = [
            { id: "p-1", invitees: [], coordinator: { type: "instance" as const, instanceId: "d-3" } },
            { id: "p-2", invitees: [], coordinator: { type: "instance" as const, instanceId: "d-2" } },
        ];

        expect(coordinatedChannels("d-3", projects)).toEqual([{ kind: "project", projectId: "p-1" }]);
        expect(coordinatedChannels("d-1", projects)).toEqual([]);
    });

    it("걷은 팀 채널이 적힌 옛 기록은 채널로 읽지 않는다", () =>
    {
        expect(decodeChannel({ kind: "project", projectId: "p-1" })).toEqual({ kind: "project", projectId: "p-1" });
        expect(decodeChannel({ kind: "team", teamId: "t-1" })).toBeUndefined();
    });

    it("종류가 다른 채널은 같은 번호를 가리켜도 같은 채널이 아니다 — 디코드를 거치지 않은 옛 값이 프로젝트 채널의 청중으로 읽히지 않게", () =>
    {
        const project: ChannelScope = { kind: "project", projectId: "p-1" };
        // 디코드를 거치지 않고 들어온 옛 기록. 타입은 프로젝트 채널 하나뿐이라 억지로 맞춘다
        const legacy = { kind: "team", projectId: "p-1" } as unknown as ChannelScope;

        expect(sameChannel(project, { kind: "project", projectId: "p-1" })).toBe(true);
        expect(sameChannel(project, { kind: "project", projectId: "p-2" })).toBe(false);
        expect(sameChannel(project, legacy)).toBe(false);
        expect(sameChannel(legacy, project)).toBe(false);
    });
});

describe("멘션", () =>
{
    it("먼저 호출한 구성원을 찾고, 같은 자리에서 둘이 맞으면 이름이 긴 쪽이다", () =>
    {
        expect(mentionOf("@카피 라이터 먼저, 그다음 @리서처", roster)).toBe(writer);
        expect(mentionOf("@리서처 2 에게 부탁해요", roster)).toBe(researcher2);
        expect(mentionOf("리서처 에게 부탁해요", roster)).toBeUndefined();
    });

    it("받는 이에게 넘기는 글에서는 멘션 하나와 그 둘레의 빈칸을 빼고, 멘션만 적었으면 적은 그대로 넘긴다", () =>
    {
        expect(withoutMention("@리서처 README 의 오타를 고쳐 줘", "리서처")).toBe("README 의 오타를 고쳐 줘");
        expect(withoutMention("이것 좀 @리서처 봐 줘", "리서처")).toBe("이것 좀 봐 줘");
        expect(withoutMention("봐 줘 @리서처", "리서처")).toBe("봐 줘");
        expect(withoutMention(" @리서처 ", "리서처")).toBe("@리서처");
    });
});

describe("채널 본문의 말을 받는 이", () =>
{
    it("호출한 구성원이 코디네이터보다 앞서 받고, 그 에이전트에게는 멘션을 뺀 글이 간다", () =>
    {
        expect(routeOf("@리서처 조사해 줘", { kind: "project", roster, coordinator: writer })).toEqual({ kind: "mentioned", agent: researcher, text: "조사해 줘" });
    });

    it("아무도 호출하지 않으면 팀 채널은 팀장, 프로젝트 채널은 프로젝트의 코디네이터가 받는다", () =>
    {
        expect(routeOf("조사해 줘", { kind: "project", roster, coordinator: writer })).toEqual({ kind: "coordinator", agent: writer, text: "조사해 줘" });
        expect(routeOf("조사해 줘", { kind: "project", roster, coordinator: researcher })).toEqual({ kind: "coordinator", agent: researcher, text: "조사해 줘" });
    });

    it("코디네이터가 없으면 아무도 받지 않는다. 고용한 에이전트 없는 세션으로 받지 않는다", () =>
    {
        expect(routeOf("조사해 줘", { kind: "project", roster })).toEqual({ kind: "nobody" });
    });

    it("사람을 멘션한 말은 받는 이를 바꾸지 않는다", () =>
    {
        expect(routeOf("@felix 이것 좀 봐 줘", { kind: "project", roster, coordinator: writer })).toEqual({ kind: "coordinator", agent: writer, text: "@felix 이것 좀 봐 줘" });
        expect(routeOf("@felix 이것 좀 봐 줘", { kind: "project", roster })).toEqual({ kind: "nobody" });
    });

    it("구성원이 아닌 이름을 호출하면 호출하지 않은 것과 같다", () =>
    {
        expect(routeOf("@모르는이 조사해 줘", { kind: "project", roster: [researcher], coordinator: researcher }).kind).toBe("coordinator");
    });

    it("본문에서 코디네이터를 멘션하면 멘션 없는 말처럼 코디네이터가 받고(10c-5), 넘기는 글에서 멘션을 뺀다", () =>
    {
        expect(routeOf("@카피 라이터 이번 주 일을 정리해 줘", { kind: "project", roster, coordinator: writer })).toEqual({ kind: "coordinator", agent: writer, text: "이번 주 일을 정리해 줘" });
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
    // ⚠ 코디네이터(카피 라이터)는 스레드에 세션이 없고, 그 스레드에서 받은 말은 채널 세션(s-channel)에 있다. 연 턴에 그 자리가 선다
    const sessions = [{ sessionId: "s-channel", instanceId: "d-3" }, { sessionId: "s-2", instanceId: "d-1" }];

    it("스레드에서 코디네이터를 멘션하면 그 스레드의 세션이 아니라 코디네이터의 채널 세션으로 가고, 넘기는 글에서 멘션을 뺀다", () =>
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
    it("코디네이터가 채널 세션에서 thread.open 을 맡을 이 없이 호출하면 자기 스레드를 연다", () =>
    {
        expect(threadOpenPlan({ member: false, byPerson: true, openOwn: 0 })).toEqual({ kind: "own" });
    });

    it("채널에서 맡을 이를 주면 지금처럼 그 팀원에게 맡긴다. 시스템이 실행한 턴에서도 맡길 수 있다", () =>
    {
        expect(threadOpenPlan({ member: true, byPerson: true, openOwn: 0 })).toEqual({ kind: "delegate" });
        expect(threadOpenPlan({ member: true, byPerson: false, openOwn: 0 })).toEqual({ kind: "delegate" });
    });

    it("INV-AGENT-03 시스템이 실행한 턴에서는 맡을 이 없는 thread.open 을 거절한다 — 스레드 끝 → 실행하기 → 새 스레드의 고리가 사람 없이 실행되지 않는다", () =>
    {
        expect(threadOpenPlan({ member: false, byPerson: false, openOwn: 0 })).toEqual({ kind: "refused", reason: "woken" });
    });

    it("끝나지 않은 자기 스레드가 상한에 닿으면 자기 스레드를 거절한다. 맡기기는 그 수와 상관없다", () =>
    {
        expect(OWN_THREAD_LIMIT).toBe(3);
        expect(threadOpenPlan({ member: false, byPerson: true, openOwn: OWN_THREAD_LIMIT - 1 })).toEqual({ kind: "own" });
        expect(threadOpenPlan({ member: false, byPerson: true, openOwn: OWN_THREAD_LIMIT })).toEqual({ kind: "refused", reason: "limit" });
        expect(threadOpenPlan({ member: true, byPerson: true, openOwn: OWN_THREAD_LIMIT + 2 })).toEqual({ kind: "delegate" });
    });
});

describe("끝나지 않은 자기 세션의 수(2026-12-09)", () =>
{
    it("끝나지 않은 자기 세션만 센다. 채널 세션 · 끝난 세션 · 다른 에이전트의 세션은 세지 않고, 끝났다가 다시 열린 세션은 다시 센다", () =>
    {
        const mine = { instanceId: "h", channelSession: false, closed: false };

        expect(ownOpenSessions([
            mine,
            { ...mine, channelSession: true },
            { ...mine, closed: true },
            { ...mine, instanceId: "copy" },
            {},
        ].map((each) => ({ channelSession: false, closed: false, ...each })), "h")).toBe(1);
        expect(ownOpenSessions([mine, { ...mine, closed: false }], "h")).toBe(2);
    });
});
