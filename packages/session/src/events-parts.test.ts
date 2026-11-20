import { describe, expect, it } from "vitest";

import { Schema } from "effect";

import { SessionEvent } from "./events";
import { speakerOf, unattendedTurn } from "./events-parts";
import { fold } from "./view";

const person = { userId: "u1", name: "지수" };
const relay = { via: "coordinator.send", from: { instanceId: "d1", name: "조사" }, sessionId: "s2", origin: "s1", hops: 1 } as const;

describe("사람이 없는 턴", () =>
{
    it("사람이 보내지 않은 말로 시작한 턴은 사람이 없는 턴이다: 트리거(스케줄러 · 웹훅 · 앱 이벤트) · 에이전트가 전한 말 · 스레드 끝 알림 · 앱이 청한 재실행 · 세션의 재실행", () =>
    {
        expect(unattendedTurn({ trigger: { id: "t1" } })).toBe(true);
        expect(unattendedTurn({ relay })).toBe(true);
        expect(unattendedTurn({ wake: true })).toBe(true);
        expect(unattendedTurn({})).toBe(true);
    });

    it("사람이 보낸 말 · 사람이 채널에 남긴 말로 시작한 턴은 트리거의 스레드여도 사람이 있는 턴이다", () =>
    {
        expect(unattendedTurn({ by: person })).toBe(false);
        expect(unattendedTurn({ inbound: { person } })).toBe(false);
        expect(unattendedTurn({ trigger: { id: "t1" }, by: person })).toBe(false);
    });
});

describe("코디네이터가 맡긴 스레드의 첫 턴(2026-11-19)", () =>
{
    const delegated = { via: "thread.open", from: { instanceId: "lead", name: "하모니" }, sessionId: "s1", threadId: "m1", origin: "s1#0", hops: 1 } as const;

    it("코디네이터가 사람이 시작한 턴에서 맡긴 스레드의 첫 턴은 사람이 있는 턴이고 그 사람이 승인한다", () =>
    {
        const said = { relay: { ...delegated, onBehalfOf: person } };
        const view = fold([
            { kind: "user.said", text: "가을 카피를 써 줘", ...said },
            { kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "Bash", input: { command: "ls" } },
        ]);

        expect(unattendedTurn(said)).toBe(false);
        expect(speakerOf(said)).toEqual(person);
        expect(view.turns.find((turn) => turn.kind === "approval")).toMatchObject({ startedBy: person });
        // 대화에는 여전히 코디네이터가 전한 말로 선다. 사람이 친 말이 아니다
        expect(view.turns[0]).toMatchObject({ kind: "said", relay: { name: "하모니", via: "thread.open" } });
        expect(view.turns[0]).not.toHaveProperty("person");
    });

    it("사람이 없는 턴에서 맡긴 스레드는 사람이 없는 턴이다", () =>
    {
        expect(unattendedTurn({ relay: delegated })).toBe(true);
        expect(speakerOf({ relay: delegated })).toBeUndefined();
    });

    it("맡긴 사람이 없는 지난 녹화의 꼬리표도 그대로 읽힌다", () =>
    {
        const decoded = Schema.decodeUnknownSync(SessionEvent)({ kind: "user.said", text: "가을 카피를 써 줘", relay: delegated });

        expect(decoded).toMatchObject({ relay: delegated });
    });
});
