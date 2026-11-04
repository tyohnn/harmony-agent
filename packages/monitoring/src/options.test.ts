import { assert, describe, it } from "vitest";

import { posthogOptions, reportProperties, requestErrorProperties, scrubProperties } from "./options.ts";

const TOKEN = "phc_public";

describe("posthogOptions", () =>
{
    it("토큰이 없으면 오류 추적을 켜지 않는다", () =>
    {
        assert.isNull(posthogOptions("web", {}));
        assert.isNull(posthogOptions("web", { NEXT_PUBLIC_POSTHOG_TOKEN: "  " }));
        assert.isNull(posthogOptions("web", { VERCEL_ENV: "production" }));
    });

    it("운영 배포는 production, 미리보기 배포는 preview 로 나눠 싣는다", () =>
    {
        assert.strictEqual(posthogOptions("web", { NEXT_PUBLIC_POSTHOG_TOKEN: TOKEN, VERCEL_ENV: "production" })?.environment, "production");
        assert.strictEqual(posthogOptions("web", { NEXT_PUBLIC_POSTHOG_TOKEN: TOKEN, VERCEL_ENV: "preview" })?.environment, "preview");
        assert.strictEqual(posthogOptions("web", { NEXT_PUBLIC_POSTHOG_TOKEN: TOKEN })?.environment, "development");

        // 브라우저는 빌드가 박아 넣은 짝을 읽는다
        assert.strictEqual(
            posthogOptions("web", { NEXT_PUBLIC_POSTHOG_TOKEN: TOKEN, NEXT_PUBLIC_VERCEL_ENV: "production" })?.environment,
            "production",
        );
    });

    it("배포한 커밋을 release 로 싣는다", () =>
    {
        assert.strictEqual(posthogOptions("law", { NEXT_PUBLIC_POSTHOG_TOKEN: TOKEN, VERCEL_GIT_COMMIT_SHA: "c2b455e6" })?.release, "c2b455e6");
        assert.strictEqual(
            posthogOptions("law", { NEXT_PUBLIC_POSTHOG_TOKEN: TOKEN, NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: "62c82bce" })?.release,
            "62c82bce",
        );
        assert.isUndefined(posthogOptions("law", { NEXT_PUBLIC_POSTHOG_TOKEN: TOKEN })?.release);
    });

    it("리전이 eu 면 유럽 호스트로 보낸다", () =>
    {
        assert.strictEqual(posthogOptions("web", { NEXT_PUBLIC_POSTHOG_TOKEN: TOKEN })?.host, "https://us.i.posthog.com");
        assert.strictEqual(posthogOptions("web", { NEXT_PUBLIC_POSTHOG_TOKEN: TOKEN, NEXT_PUBLIC_POSTHOG_REGION: "eu" })?.host, "https://eu.i.posthog.com");
    });
});

describe("scrubProperties", () =>
{
    it("보내기 전에 IP · 위치와, 어느 칸에 있든 주소의 질의를 지운다", () =>
    {
        const scrubbed = scrubProperties({
            $ip: "203.0.113.7",
            $current_url: "https://admin.example.test/invoices?company=acme&token=secret#top",
            $referrer: "https://admin.example.test/deals?q=홍길동",
            $initial_referrer: "$direct",
            $session_entry_url: "https://admin.example.test/settings/billing/toss?paymentKey=pk&amount=9900",
            $session_entry_referrer: "https://pay.example.test/return?authKey=ak",
            $pathname: "/invoices",
            $exception_list: [{
                type: "Error",
                value: "fetch https://api.example.test/v1?key=secret failed",
                stacktrace: { frames: [{ filename: "https://admin.example.test/notes?q=홍길동", lineno: 1 }] },
            }],
        });

        assert.deepEqual(scrubbed, {
            $current_url: "https://admin.example.test/invoices",
            $referrer: "https://admin.example.test/deals",
            $initial_referrer: "$direct",
            $session_entry_url: "https://admin.example.test/settings/billing/toss",
            $session_entry_referrer: "https://pay.example.test/return",
            $pathname: "/invoices",
            $exception_list: [{
                type: "Error",
                value: "fetch https://api.example.test/v1 failed",
                stacktrace: { frames: [{ filename: "https://admin.example.test/notes", lineno: 1 }] },
            }],
            $geoip_disable: true,
        });
    });

    it("문구와 스택과 곁들인 자료에 섞인 메일 주소와 전화번호를 가린다", () =>
    {
        const scrubbed = scrubProperties({
            message: "발송기: kim@example.test 로 보내지 못했다",
            $exception_list: [{
                type: "Error",
                value: "550 rejected: lee@example.co.kr, 010-1234-5678",
                stacktrace: { frames: [{ filename: "app/mail.ts", lineno: 3 }] },
            }],
            logged: [{ reason: "+82 10 9876 5432 번호가 없다", count: 3 }],
        });

        assert.strictEqual(scrubbed["message"], "발송기: [메일] 로 보내지 못했다");
        assert.deepEqual(scrubbed["$exception_list"], [{
            type: "Error",
            value: "550 rejected: [메일], [전화]",
            stacktrace: { frames: [{ filename: "app/mail.ts", lineno: 3 }] },
        }]);
        assert.deepEqual(scrubbed["logged"], [{ reason: "[전화] 번호가 없다", count: 3 }]);
    });
});

describe("reportProperties", () =>
{
    const options = { token: TOKEN, host: "https://us.i.posthog.com", environment: "production", release: "c2b455e6", app: "web" } as const;

    it("같은 줄에서 난 실패는 첫 문장으로 한 이슈에 묶는다", () =>
    {
        const first = reportProperties({ level: "error", message: "청구를 마치지 못했다", error: new Error("timeout"), extra: [] }, options);
        const second = reportProperties({ level: "error", message: "청구를 마치지 못했다", error: new Error("ECONNRESET"), extra: [] }, options);

        assert.strictEqual(first["$exception_fingerprint"], "청구를 마치지 못했다");
        assert.strictEqual(first["$exception_fingerprint"], second["$exception_fingerprint"]);
    });

    it("앱 · 환경 · 커밋 · 수준과 곁들인 자료를 싣는다", () =>
    {
        const properties = reportProperties({ level: "fatal", message: "멈췄다", error: undefined, extra: [{ name: "TOSS_SECRET_KEY" }] }, options);

        assert.deepEqual(properties, {
            $exception_fingerprint: "멈췄다",
            $exception_level: "fatal",
            message: "멈췄다",
            logged: [{ name: "TOSS_SECRET_KEY" }],
            app: "web",
            environment: "production",
            release: "c2b455e6",
            $process_person_profile: false,
        });
    });
});

describe("requestErrorProperties", () =>
{
    const options = { token: TOKEN, host: "https://us.i.posthog.com", environment: "preview", release: undefined, app: "agent" } as const;

    it("던져진 오류에는 질의를 지운 경로와 라우트를 싣고 머리글은 싣지 않는다", () =>
    {
        // Next 는 머리글도 함께 넘긴다
        const request = { path: "/conversations/7?token=secret#top", method: "POST", headers: { cookie: "sb-access-token=secret" } };
        const properties = requestErrorProperties(
            request,
            { routerKind: "App Router", routePath: "/conversations/[id]", routeType: "action" },
            options,
        );

        assert.deepEqual(properties, {
            $pathname: "/conversations/7",
            method: "POST",
            router_kind: "App Router",
            route_path: "/conversations/[id]",
            route_type: "action",
            app: "agent",
            environment: "preview",
            release: undefined,
            $process_person_profile: false,
        });
    });
});
