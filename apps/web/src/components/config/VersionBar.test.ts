import { describe, expect, it } from "vitest";

import { versionLabel } from "./VersionBar";

describe("버전 목록의 줄", () =>
{
    it("만든 날을 주면 「2 최신 · 11월 8일에 만듦」으로 적고, 지난 버전은 「최신」이 없다", () =>
    {
        const iso = new Date(2026, 10, 8, 12).toISOString();

        expect(versionLabel(2, 2, iso)).toBe("2 최신 · 11월 8일에 만듦");
        expect(versionLabel(1, 2, iso)).toBe("1 · 11월 8일에 만듦");
    });

    it("만든 날이 없거나 읽을 수 없으면 번호만 적는다", () =>
    {
        expect(versionLabel(1, 1, undefined)).toBe("1 최신");
        expect(versionLabel(3, 4, "nope")).toBe("3");
    });
});
