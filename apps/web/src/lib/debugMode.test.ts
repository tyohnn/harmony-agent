import { describe, expect, it } from "vitest";

import { DEBUG_KEY, debugModeOf, debugValue } from "./debugMode";

describe("디버그 모드", () =>
{
    it("기본은 고객 모드다. 저장한 값이 「on」일 때만 디버그 모드이고, 값이 없거나 읽지 못하면 고객 모드다", () =>
    {
        expect(debugModeOf(null)).toBe(false);
        expect(debugModeOf("off")).toBe(false);
        expect(debugModeOf("true")).toBe(false);
        expect(debugModeOf("on")).toBe(true);
    });

    it("켜면 「on」을, 끄면 「off」를 같은 키에 적는다", () =>
    {
        expect(DEBUG_KEY).toBe("os-playground:debug");
        expect([debugValue(true), debugValue(false)]).toEqual(["on", "off"]);
    });
});
