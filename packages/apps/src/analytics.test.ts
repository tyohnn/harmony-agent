import { describe, expect, it } from "vitest";

import { appAnalytics, dayOf } from "./analytics";
import { modelToolFacts, type ToolCallFact } from "./records";

const NOW = new Date("2026-11-06T12:00:00.000Z");

const at = (iso: string): number => Date.parse(iso);

const call = (iso: string, tool: string, ok = true, sessionId = "s1"): ToolCallFact => ({ sessionId, tool, source: "model", ok, at: at(iso) });

describe("콘솔의 애널리틱스", () =>
{
    it("창의 날은 오늘까지 빠짐없이 서고, 그날 처음 설치한 조직과 성공 · 실패한 호출을 센다", () =>
    {
        const result = appAnalytics([
            { installedAt: "2026-11-05T09:00:00.000Z", versionId: "v1", calls: [call("2026-11-05T10:00:00.000Z", "list_cards"), call("2026-11-06T01:00:00.000Z", "add_card", false)] },
            { installedAt: "2026-11-06T02:00:00.000Z", versionId: "v2", calls: [call("2026-11-06T03:00:00.000Z", "list_cards", true, "s2")] },
        ], NOW, 7);

        expect(result.window).toEqual({ from: "2026-10-31", to: "2026-11-06", days: 7 });
        expect(result.series).toHaveLength(7);
        expect(result.series.at(-2)).toEqual({ day: "2026-11-05", installs: 1, ok: 1, failed: 0 });
        expect(result.series.at(-1)).toEqual({ day: "2026-11-06", installs: 1, ok: 1, failed: 1 });
        expect(result.series[0]).toEqual({ day: "2026-10-31", installs: 0, ok: 0, failed: 0 });
        expect(result.calls).toEqual({ total: 3, failed: 1, sessions: 2 });
        expect(result.installs).toEqual({ total: 2, byVersion: [{ versionId: "v1", installs: 1 }, { versionId: "v2", installs: 1 }] });
    });

    it("활성 조직은 그 기간에 도구를 한 번이라도 호출한 조직이고, 창 밖의 호출은 도구 표와 합계에 들지 않는다", () =>
    {
        const result = appAnalytics([
            { installedAt: "2026-09-01T00:00:00.000Z", versionId: "v1", calls: [call("2026-10-20T00:00:00.000Z", "list_cards")] },
            { installedAt: "2026-09-01T00:00:00.000Z", versionId: "v1", calls: [call("2026-11-04T00:00:00.000Z", "list_cards")] },
            { installedAt: "2026-09-01T00:00:00.000Z", versionId: "v1", calls: [call("2026-08-01T00:00:00.000Z", "list_cards")] },
        ], NOW, 30);

        expect(result.activeOrgs).toEqual({ last7: 1, last30: 2 });
        expect(result.calls.total).toBe(2);
        expect(result.tools).toEqual([expect.objectContaining({ tool: "list_cards", calls: 2 })]);
        expect(result.installs.total).toBe(3);
    });

    it("날은 UTC 의 날짜다", () =>
    {
        expect(dayOf(at("2026-11-05T23:59:59.000Z"))).toBe("2026-11-05");
        expect(dayOf(at("2026-11-06T00:00:00.000Z"))).toBe("2026-11-06");
    });

    it("세션의 이벤트에서 그 앱의 도구 호출만 모으고, 오류로 돌아온 호출은 실패다", () =>
    {
        const facts = modelToolFacts("cards", "s1", 1000, [
            { at: 10, event: { kind: "tool.called", toolUseId: "a", name: "mcp__cards__list_cards", input: {} } },
            { at: 20, event: { kind: "tool.returned", toolUseId: "a", output: "ok", isError: false } },
            { at: 30, event: { kind: "tool.called", toolUseId: "b", name: "mcp__cards__add_card", input: {} } },
            { at: 40, event: { kind: "tool.returned", toolUseId: "b", output: "no", isError: true } },
            { at: 50, event: { kind: "tool.called", toolUseId: "c", name: "mcp__other__x", input: {} } },
            { at: 60, event: { kind: "tool.called", toolUseId: "d", name: "Read", input: {} } },
        ]);

        expect(facts).toEqual([
            { sessionId: "s1", tool: "list_cards", source: "model", ok: true, at: 1010 },
            { sessionId: "s1", tool: "add_card", source: "model", ok: false, at: 1030 },
        ]);
    });
});
