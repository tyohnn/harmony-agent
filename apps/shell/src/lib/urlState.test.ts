import { describe, expect, it } from "vitest";

import { choiceFrom, withParams } from "./urlState";

/**
 * 화면의 탭과 다이얼로그를 주소에 둔다. 서버가 주소로 연 탭 · 다이얼로그의 값만 읽는다.
 */
const TABS = ["config", "sessions", "deployments"] as const;

describe("주소의 탭 · 창", () =>
{
    it("선택할 수 있는 값이면 그 값이다", () =>
    {
        expect(choiceFrom(new URLSearchParams("tab=sessions"), "tab", TABS, "config")).toBe("sessions");
    });

    it("모르는 값 · 빈 값 · 없는 값이면 기본값이다", () =>
    {
        expect(choiceFrom(new URLSearchParams("tab=hack"), "tab", TABS, "config")).toBe("config");
        expect(choiceFrom(new URLSearchParams("tab="), "tab", TABS, "config")).toBe("config");
        expect(choiceFrom(new URLSearchParams(""), "tab", TABS, "config")).toBe("config");
    });

    it("바꾸는 값만 적고 주소의 다른 값은 둔다", () =>
    {
        expect(withParams("?thread=9&tab=config", { tab: "sessions" })).toBe("?thread=9&tab=sessions");
    });

    it("값을 비우면 그 이름을 빼고, 남은 것이 없으면 빈 문자열이다", () =>
    {
        expect(withParams("?details=members&thread=9", { details: undefined })).toBe("?thread=9");
        expect(withParams("details=members", { details: undefined })).toBe("");
    });
});
