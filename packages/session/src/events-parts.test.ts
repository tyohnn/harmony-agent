import { describe, expect, it } from "vitest";

import { unattendedTurn } from "./events-parts";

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
