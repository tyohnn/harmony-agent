import { getMiddlewareMatchers } from "next/dist/build/analysis/get-page-static-info";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { config, proxy } from "./proxy";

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
    it("개발자 문서(/docs · /docs/…)는 지나지 않고, docs 로 시작하는 다른 주소는 지난다", () =>
    {
        expect(guarded("/docs")).toBe(false);
        expect(guarded("/docs/board")).toBe(false);
        expect(guarded("/docsfoo")).toBe(true);
        expect(guarded("/docs-admin")).toBe(true);
        expect(guarded("/sessions")).toBe(true);
    });

    it.each([
        ["/sandbox", ["/sandboxes", "/sandbox-admin"]],
        ["/login", ["/login-history", "/logins"]],
        ["/no-access", ["/no-access-log", "/no-accessx"]],
        ["/welcome", ["/welcome-back", "/welcomes"]],
        ["/drive-preview", ["/drive-preview-admin", "/drive-previews"]],
    ] as const)("%s 화면 하나는 지나지 않고, 그 이름으로 시작하는 다른 주소는 지난다", (path, lookalikes) =>
    {
        expect(guarded(path)).toBe(false);

        for (const lookalike of lookalikes)
        {
            expect(guarded(lookalike)).toBe(true);
        }
    });

    it.each(["/sandbox", "/login", "/no-access", "/welcome", "/drive-preview", "/docs"])("%s 의 전송 꼴(.rsc · .segments/….segment.rsc)도 지나지 않고, 전송 꼴이 아닌 .segments/ 주소는 지난다", (path) =>
    {
        for (const transport of transports(path))
        {
            expect(guarded(transport)).toBe(false);
        }

        expect(guarded(`${path}.segments/x`)).toBe(true);
        expect(guarded(`${path}.segments/x/y`)).toBe(true);
    });

    it("하위 주소만 여는 항목(/invite/… · /p/… · /oauth/…)은 하위 주소만 지나지 않고, 같은 글자로 시작하는 주소는 지난다", () =>
    {
        expect(guarded("/invite/abc")).toBe(false);
        expect(guarded("/p/abc")).toBe(false);
        expect(guarded("/oauth/client-metadata.json")).toBe(false);
        expect(guarded("/invites")).toBe(true);
        expect(guarded("/projects")).toBe(true);
        expect(guarded("/oauthx")).toBe(true);
    });

    it("앱 화면의 출처로 온 요청은 주소가 무엇이든 로그인으로 보내지 않는다", async () =>
    {
        for (const path of ["/sandbox", "/sandboxes", "/sessions"])
        {
            const response = await proxy(new NextRequest(`http://app--sample-todo.sandbox.localhost:3801${path}`));

            expect(response.headers.get("location")).toBeNull();
        }
    });
});
