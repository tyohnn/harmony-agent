import { describe, expect, it } from "vitest";

import { isCron, parseDefinition } from "./definition";

describe("워크플로 정의 읽기", () =>
{
    it("이름과 트리거(일정 · 웹훅 · 앱 이벤트)를 읽고, 트리거가 없으면 빈 목록이다", () =>
    {
        expect(parseDefinition({ name: "월말결산", triggers: [{ kind: "schedule", cron: "0 9 1 * *", timeZone: "Asia/Seoul" }, { kind: "webhook" }] })).toEqual({
            definition: { name: "월말결산", triggers: [{ kind: "schedule", cron: "0 9 1 * *", timeZone: "Asia/Seoul" }, { kind: "webhook" }] },
        });
        expect(parseDefinition({ name: "손으로만" })).toEqual({ definition: { name: "손으로만", triggers: [] } });
    });

    it("이름이 없거나 모르는 트리거면 고칠 길을 알리고 받지 않는다", () =>
    {
        expect(parseDefinition({ triggers: [] })).toMatchObject({ issue: expect.stringContaining("name") });
        expect(parseDefinition({ name: "a", triggers: [{ kind: "email" }] })).toMatchObject({ issue: expect.stringContaining("셋뿐") });
        expect(parseDefinition(undefined)).toMatchObject({ issue: expect.stringContaining("export default") });
    });

    it("트리거는 10개까지 받는다", () =>
    {
        const triggers = Array.from({ length: 11 }, () => ({ kind: "webhook" }));

        expect(parseDefinition({ name: "a", triggers: triggers.slice(0, 10) })).toHaveProperty("definition");
        expect(parseDefinition({ name: "a", triggers })).toHaveProperty("issue");
    });

    it("cron 은 다섯 칸만 받는다", () =>
    {
        expect(isCron("0 9 1 * *")).toBe(true);
        expect(isCron("*/15 9-18 * * 1-5")).toBe(true);
        expect(isCron("0 9 * *")).toBe(false);
        expect(isCron("0 9 1 * * 2026")).toBe(false);
        expect(isCron("@daily")).toBe(false);
    });
});
