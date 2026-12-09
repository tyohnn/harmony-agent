import { describe, expect, it } from "vitest";

import { runningLine } from "./runningLine";

describe("실행 중 표시의 한 줄", () =>
{
    it("생각할 때는 걸린 시간 · 이번 턴의 토큰 · 하는 일을 적는다", () =>
    {
        expect(runningLine({ kind: "status", label: "생각 중" }, 1_968_000, 19_500)).toEqual({ kind: "status", text: "32분 48초 · 19.5k 토큰 · 생각 중" });
    });

    it("토큰이 아직 없으면 토큰을 빼고, 1분이 안 되면 초만 적는다", () =>
    {
        expect(runningLine({ kind: "status", label: "생각 중" }, 48_400, 0)).toEqual({ kind: "status", text: "48초 · 생각 중" });
    });

    it("한 시간을 넘으면 시간과 분으로 적는다", () =>
    {
        expect(runningLine({ kind: "status", label: "승인을 기다리는 중" }, 3_720_000, 950)).toEqual({ kind: "status", text: "1시간 2분 · 950 토큰 · 승인을 기다리는 중" });
    });

    it("도구가 실행될 때는 그 설명과 걸린 시간을 따로 돌려주고, 펼칠 표는 활동이 정한 대로 둔다", () =>
    {
        expect(runningLine({ kind: "tool", label: "Showing the deployment's memory files", more: true }, 1_943_000, 19_500))
            .toEqual({ kind: "tool", label: "Showing the deployment's memory files", time: "32분 23초", more: true });
        expect(runningLine({ kind: "tool", label: "실행 중 명령어", more: false }, 1_918_000, 0))
            .toEqual({ kind: "tool", label: "실행 중 명령어", time: "31분 58초", more: false });
    });
});
