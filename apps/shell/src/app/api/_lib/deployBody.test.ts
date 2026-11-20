import { describe, expect, it } from "vitest";

import { readDeployBody } from "./deployBody";

describe("에이전트 고용하기의 몸", () =>
{
    it("이름 · 버전 · 초기 메시지 · 예산 · 환경을 읽는다", () =>
    {
        expect(readDeployBody({ name: "카피", agentVersion: 2, initialMessage: "안녕", budgetUsd: 3, environmentId: "env_1" })).toEqual({
            ok: true,
            value: { name: "카피", agentVersion: 2, initialMessage: "안녕", budgetUsd: 3, environmentId: "env_1" },
        });
    });

    it("이름이 없거나 비었거나 예산이 0 이하면 400 이다", () =>
    {
        expect([readDeployBody(null), readDeployBody({ name: "  " }), readDeployBody({ name: "카피", budgetUsd: 0 })]).toEqual([
            { ok: false, error: "고용한 에이전트의 이름을 적어 주세요." },
            { ok: false, error: "고용한 에이전트의 이름을 적어 주세요." },
            { ok: false, error: "예산은 0보다 커야 해요." },
        ]);
    });

    it("옛 몸의 schedule · hookTarget 이 하나라도 있으면 버리지 않고 400 으로 거절하며, 스케줄러 · 웹훅은 프로젝트의 트리거에서 정하라고 알린다", () =>
    {
        const refused = { ok: false, error: "스케줄러 · 웹훅은 프로젝트의 트리거에서 정해 주세요. schedule · hookTarget 을 빼고 다시 보내 주세요." };

        expect([
            readDeployBody({ name: "카피", schedule: { expression: "0 9 * * *", timezone: "Asia/Seoul" } }),
            readDeployBody({ name: "카피", hookTarget: "new" }),
            readDeployBody({ name: "카피", schedule: null }),
        ]).toEqual([refused, refused, refused]);
    });
});
