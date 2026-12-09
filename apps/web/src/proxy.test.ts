import { pathToRegexp } from "next/dist/compiled/path-to-regexp";
import { describe, expect, it } from "vitest";

import { config } from "./proxy";

const guarded = (path: string): boolean => pathToRegexp(config.matcher[0] ?? "").test(path);

describe("프록시가 지나는 주소", () =>
{
    it("개발자 문서(/docs · /docs/…)는 지나지 않고, docs 로 시작하는 다른 주소는 지난다", () =>
    {
        expect(guarded("/docs")).toBe(false);
        expect(guarded("/docs/board")).toBe(false);
        expect(guarded("/docsfoo")).toBe(true);
        expect(guarded("/docs-admin")).toBe(true);
        expect(guarded("/sessions")).toBe(true);
    });
});
