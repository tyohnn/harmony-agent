import { describe, expect, it } from "vitest";

import { initialOf } from "./meApi";
import { safeNext } from "./paths";

describe("로그인 뒤 돌아갈 곳", () =>
{
    it("이 창 안의 경로면 그대로 돌아가고, 쿼리도 함께 간다", () =>
    {
        expect(safeNext("/teams")).toBe("/teams");
        expect(safeNext("/sessions/1?thread=2")).toBe("/sessions/1?thread=2");
    });

    it("다른 사이트 · 프로토콜 상대 주소 · 역슬래시 · 로그인 자신이면 처음으로 간다", () =>
    {
        for (const given of ["https://evil.example", "//evil.example", "/\\evil.example", "/login?next=/teams", "teams", null, undefined])
        {
            expect(safeNext(given)).toBe("/sessions");
        }
    });
});

describe("조직의 첫 글자", () =>
{
    it("이름의 첫 글자를 쓰고, 빈 이름이면 점을 쓴다", () =>
    {
        expect(initialOf("이웃 조직")).toBe("이");
        expect(initialOf(" Playground")).toBe("P");
        expect(initialOf("")).toBe("·");
    });
});
