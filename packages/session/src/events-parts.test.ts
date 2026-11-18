import { describe, expect, it } from "vitest";

import { unattendedTurn } from "./events-parts";

const person = { userId: "u1", name: "지수" };

describe("사람이 없는 턴", () =>
{
    it("프로젝트의 트리거(스케줄러 · 웹훅 · 앱 이벤트)가 실행한 말로 시작한 턴은 사람이 없는 턴이다", () =>
    {
        expect(unattendedTurn({ trigger: { id: "t1" } })).toBe(true);
    });

    it("사람이 보낸 말 · 사람이 채널에 남긴 말로 시작한 턴은 트리거의 스레드여도 사람이 있는 턴이다", () =>
    {
        expect(unattendedTurn({ by: person })).toBe(false);
        expect(unattendedTurn({ inbound: { person } })).toBe(false);
        expect(unattendedTurn({ trigger: { id: "t1" }, by: person })).toBe(false);
    });

    it("에이전트가 전한 말 · 스레드 끝 알림 · 세션의 재실행처럼 트리거가 아닌 말은 보낸 사람이 없어도 사람이 없는 턴으로 치지 않는다", () =>
    {
        expect(unattendedTurn({})).toBe(false);
    });
});
