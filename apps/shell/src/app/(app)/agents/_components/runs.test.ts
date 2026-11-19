import { describe, expect, it } from "vitest";

import type { DeploymentRunRow } from "@/lib/agentsApi";

import { filterRuns, runDisplayId } from "./runs";

const run = (id: string, patch: Partial<DeploymentRunRow> = {}): DeploymentRunRow => ({ id, trigger: "manual", status: "succeeded", startedAt: "2026-11-08T00:00:00Z", ...patch });

const ALL = { query: "", trigger: "all", result: "all" } as const;

/**
 * 실행 기록 표의 번호와 거르기.
 */
describe("실행 번호", () =>
{
    it("DB 의 번호에서 하이픈을 걷고 24자만 남겨 drun_ 을 붙인다", () =>
    {
        expect(runDisplayId("a1b2c3d4-e5f6-4789-8abc-def012345678")).toBe("drun_a1b2c3d4e5f647898abcdef0");
    });
});

describe("실행 기록 거르기", () =>
{
    const runs = [
        run("11111111-1111-4111-8111-111111111111"),
        run("22222222-2222-4222-8222-222222222222", { trigger: "app", source: { type: "app_schedule", appId: "todo", appName: "할 일 카드" }, status: "failed" }),
        run("33333333-3333-4333-8333-333333333333", { trigger: "app", source: { type: "app_event", appId: "todo", appName: "할 일 카드", event: "card.added" }, status: "started" }),
        run("44444444-4444-4444-8444-444444444444"),
    ];

    it("조건이 없으면 모두 보인다", () =>
    {
        expect(filterRuns(runs, ALL)).toHaveLength(4);
    });

    it("번호는 보이는 번호나 DB 의 번호와 정확히 같을 때만 맞는다", () =>
    {
        expect(filterRuns(runs, { ...ALL, query: runDisplayId(runs[1]?.id ?? "") }).map((item) => item.id)).toEqual([runs[1]?.id]);
        expect(filterRuns(runs, { ...ALL, query: runs[0]?.id ?? "" })).toHaveLength(1);
        expect(filterRuns(runs, { ...ALL, query: "drun_1111" })).toHaveLength(0);
    });

    it("실행 계기는 수동과 앱이고, 결과와 함께 좁힌다", () =>
    {
        expect(filterRuns(runs, { ...ALL, trigger: "manual" })).toHaveLength(2);
        expect(filterRuns(runs, { ...ALL, trigger: "app" }).map((item) => item.status)).toEqual(["failed", "started"]);
        expect(filterRuns(runs, { ...ALL, trigger: "app", result: "failed" })).toHaveLength(1);
        expect(filterRuns(runs, { ...ALL, trigger: "manual", result: "failed" })).toHaveLength(0);
        expect(filterRuns(runs, { ...ALL, result: "succeeded" })).toHaveLength(2);
    });
});
