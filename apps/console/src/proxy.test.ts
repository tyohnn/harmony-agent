import { getMiddlewareMatchers } from "next/dist/build/analysis/get-page-static-info";
import { describe, expect, it } from "vitest";

import { config } from "./proxy";

/**
 * Next 가 빌드에서 짓는 그대로의 정규식. matcher 의 앞에 `_next/data/<빌드>` 를, 뒤에 같은 화면의 전송 꼴(`.json` · `.rsc` ·
 * `.segments/….segment.rsc`)을 붙인다. matcher 문자열만 따로 컴파일하면 그 꼴이 빠져 경계를 잘못 잰다.
 * ⚠ 질의(`/login?next=…`)는 보지 않는다. Next 는 주소의 경로만 matcher 에 견준다.
 */
const matchers = getMiddlewareMatchers(config.matcher, {}).map((matcher) => new RegExp(matcher.regexp));

const guarded = (path: string): boolean => matchers.some((matcher) => matcher.test(path));

/** 그 화면 하나가 쓰는 전송 꼴. 바깥 주소와 같이 지나지 않아야 한다 */
const transports = (path: string): ReadonlyArray<string> => [`${path}.rsc`, `${path}.segments/_tree.segment.rsc`];

describe("프록시가 지나는 주소", () =>
{
    it("콘솔의 화면은 지나고, 창구 · Next 의 파일은 지나지 않는다", () =>
    {
        expect(guarded("/")).toBe(true);
        expect(guarded("/apps")).toBe(true);
        expect(guarded("/review")).toBe(true);
        expect(guarded("/api/me")).toBe(false);
        expect(guarded("/_next/static/chunk.js")).toBe(false);
    });

    it("아이콘은 그 파일 하나만 지나지 않고, 그 이름으로 시작하는 다른 주소는 지난다", () =>
    {
        expect(guarded("/favicon.ico")).toBe(false);
        expect(guarded("/favicon.icox")).toBe(true);
        expect(guarded("/favicon.ico/apps")).toBe(true);
    });

    it.each([
        ["/login", ["/login-history", "/logins"]],
        ["/no-access", ["/no-access-log", "/no-accessx"]],
    ] as const)("%s 화면과 그 아래 주소는 지나지 않고, 그 이름으로 시작하는 다른 주소는 지난다", (path, lookalikes) =>
    {
        expect(guarded(path)).toBe(false);
        expect(guarded(`${path}/x`)).toBe(false);

        for (const lookalike of lookalikes)
        {
            expect(guarded(lookalike)).toBe(true);
        }
    });

    it.each(["/login", "/no-access"])("%s 의 전송 꼴(.rsc · .segments/….segment.rsc)도 지나지 않고, 전송 꼴이 아닌 .segments/ 주소는 지난다", (path) =>
    {
        for (const transport of transports(path))
        {
            expect(guarded(transport)).toBe(false);
        }

        expect(guarded(`${path}.segments/x`)).toBe(true);
        expect(guarded(`${path}.segments/x/y`)).toBe(true);
    });
});
