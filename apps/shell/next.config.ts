import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";

import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

/**
 * 개발 서버가 함께 읽는 공용 환경 파일(2026-11-08). 워크트리마다 `.env.local` 을 복사하지 않도록, 저장소 밖 한 곳(`~/.config/os-playground/.env`,
 * `OS_PLAYGROUND_ENV_FILE` 로 바꾼다)의 값을 비어 있는 변수에만 채운다. 셸의 값 · 이 앱의 `.env.local` 이 먼저다.
 *
 * ⚠ 개발에서만 읽는다. 프로덕션 빌드(e2e 의 `next start` · 배포)는 이 파일을 보지 않는다.
 * ⚠ 설정 파일은 워크스페이스의 TS 를 호출하지 않으므로 창(`apps/shell`)과 콘솔(`apps/console`)의 설정에 같은 몇 줄을 둔다.
 */
const sharedEnvFile = (process.env.OS_PLAYGROUND_ENV_FILE ?? "") === "" ? join(homedir(), ".config", "os-playground", ".env") : (process.env.OS_PLAYGROUND_ENV_FILE ?? "");

if (process.env.NODE_ENV !== "production" && existsSync(sharedEnvFile))
{
    for (const [name, value] of Object.entries(parseEnv(readFileSync(sharedEnvFile, "utf8"))))
    {
        if (process.env[name] === undefined)
        {
            process.env[name] = value;
        }
    }
}

/**
 * 앱 화면의 출처들이 공통으로 갖는 호스트 꼬리. `WIDGET_SANDBOX_ORIGIN`(기본 `http://{label}.sandbox.localhost:{port}`)에서 읽는다.
 * `@os-playground/apps` 의 `sandboxSuffix` 와 같은 규칙이다. 설정 파일은 워크스페이스의 TS 를 호출하지 않으므로 여기에 다시 적는다.
 */
const sandboxTemplate = (process.env.WIDGET_SANDBOX_ORIGIN ?? "") === "" ? "http://{label}.sandbox.localhost:{port}" : (process.env.WIDGET_SANDBOX_ORIGIN ?? "");
const sandboxHost = sandboxTemplate.replace(/^[a-z]+:\/\//, "").replace(/[:/].*$/, "").replace(/^\{label\}\./, "");

const nextConfig: NextConfig =
{
    // 워크스페이스 패키지는 raw TS 로 소비한다(빌드 산출물이 없다).
    // ⚠ `@os-playground/blocks` 를 빠뜨리면 오류 없이 블록의 스타일만 빈다. `globals.css` 의 `@source` 와 짝이다
    transpilePackages: [
        "@os-playground/shared",
        "@os-playground/ui",
        "@os-playground/blocks",
        "@os-playground/session",
        "@os-playground/kernel",
        "@os-playground/agents",
        "@os-playground/apps",
        "@os-playground/store",
    ],

    // ⚠ Agent SDK 는 묶지 않는다. 제 패키지 옆의 실행 파일(플랫폼별 패키지의 `claude`)을 찾아 띄우므로, 묶으면 그 경로를 잃는다
    // ⚠ pg 도 묶지 않는다. 선택하는 네이티브 모듈(pg-native)을 찾다가 빌드가 경고로 덮인다
    serverExternalPackages: ["@anthropic-ai/claude-agent-sdk", "pg"],

    // ⚠ 샌드박스 실행기 어댑터(C-6)는 서버 디스크의 실행기 묶음과 본보기 저장소를 읽어 자리의 샌드박스에 쓴다. 함수의 번들은 그 파일을 따라가지 못하므로 싣는다.
    //    묶음은 `build` 가 먼저 짓는다(`scripts/build-runner.mjs`)
    outputFileTracingIncludes: {
        // `turbo.json` 은 커널이 저장소의 뿌리를 찾는 표지다(`config.ts` 의 `findRoot`)
        "/**": ["../../packages/kernel/dist/runner/**", "../../examples/sample-project/**", "../../turbo.json"],
    },

    // ⚠ Cache Components 를 처음부터 켠다. 요청 데이터를 <Suspense> 밖에서 읽으면 빌드가 실패한다.
    cacheComponents: true,

    // ⚠ Partial Prefetching 은 아직 켜지 않는다. `<Link prefetch>` 가 지금처럼 동적 데이터까지 미리 받는다. 적지 않으면 빌드가 경고한다
    partialPrefetching: false,

    // ⚠ `next dev` 가 이 폴더의 CLAUDE.md 에 제 안내를 덧붙이지 않게 한다. 이 폴더의 규약은 사람이 쓴 CLAUDE.md 하나다
    agentRules: false,

    // ⚠ 창을 `127.0.0.1` 로 열면 dev 리소스(HMR)가 다른 출처로 막혀 화면이 hydrate 되지 않는다(로그인 단추가 반응하지 않는다). README 의 주소와 맞춘다
    allowedDevOrigins: ["127.0.0.1"],

    // ⚠ 앱 화면의 출처(`<이름>.sandbox.localhost`)는 창과 같은 서버에 닿는다. 그 출처로 온 요청은 샌드박스 프록시(`/sandbox`) 말고는
    //    토큰 없는 `/sandbox` 로 돌려 404 로 끝낸다. 막지 않으면 화면이 제 출처의 `/api/…` 를 같은 출처 요청으로 호출해 창의 세션을 읽는다.
    //    프록시(`proxy.ts`)를 쓰지 않은 이유는 모든 요청의 몸을 10MB 까지 메모리에 담기 때문이다(첨부 업로드가 그 길을 지난다)
    // ⚠ 드라이브 문서의 미리 보기 프레임(`/drive-preview`)은 출처 없이 선다(`sandbox allow-scripts`, allow-same-origin 이 없다). iframe 의
    //    sandbox 속성과 함께 두 겹이라, 주소로 바로 열어도 창의 쿠키 · 저장소 · 창구에 닿지 못한다. 나가는 요청(`connect-src`)도 막는다.
    //    인라인 스크립트는 Next 가 문서에 싣는 RSC 조각 때문에 연다. 개발 서버는 HMR 이 eval · 웹소켓을 쓰므로 sandbox 와 frame-ancestors 만 건다
    headers: async () => [{
        source: "/drive-preview",
        headers: [
            {
                key: "Content-Security-Policy",
                value: process.env.NODE_ENV === "development"
                    ? "sandbox allow-scripts; frame-ancestors 'self'"
                    : "sandbox allow-scripts; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' blob: data:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
            },
            { key: "X-Content-Type-Options", value: "nosniff" },
        ],
    }, {
        // 공개 링크로 연 공유 화면(3b). 검색에 싣지 않고, 어느 요청에도 주소(키)를 싣지 않는다
        source: "/p/:token*",
        headers: [
            { key: "X-Robots-Tag", value: "noindex, nofollow" },
            { key: "Referrer-Policy", value: "no-referrer" },
        ],
    }],

    // ⚠ 스킬 · 커넥터는 「앱」 한 곳으로 옮겼다(2026-11-16, `docs/decisions/2026-11-16-설치하는-단위는-앱-하나이고-조직이-만든-스킬은-조직-앱에-든다.md`).
    //    옛 주소의 북마크 · 지난 메시지의 링크가 깨지지 않게 영구히 보낸다. 들어온 질의(`?view=store` · `?q=`)는 Next 가 그대로 얹는다
    redirects: async () => [
        { source: "/customize/skills", has: [{ type: "query", key: "view", value: "store" }], destination: "/apps?kind=skills", permanent: true },
        { source: "/customize/skills", destination: "/apps", permanent: true },
        { source: "/customize/skills/upload", destination: "/apps/skills/upload", permanent: true },
        { source: "/customize/skills/store/:id", destination: "/apps/skills/store/:id", permanent: true },
        { source: "/customize/skills/:id", destination: "/apps/skills/:id", permanent: true },
        { source: "/customize/connectors", has: [{ type: "query", key: "view", value: "store" }], destination: "/apps?kind=connectors", permanent: true },
        { source: "/customize/connectors", destination: "/apps/mine", permanent: true },
        { source: "/apps/connections", destination: "/apps/mine", permanent: true },
        { source: "/apps/defaults", destination: "/customize/defaults", permanent: true },
        { source: "/customize/connectors/:slug", destination: "/apps/connectors/:slug", permanent: true },
    ],

    rewrites: async () => ({
        beforeFiles: [{
            source: "/:path((?!sandbox$).*)",
            has: [{ type: "host", value: `(?:[^.]+\\.)+${sandboxHost.replace(/\./g, "\\.")}` }],
            destination: "/sandbox",
        }],
        afterFiles: [],
        fallback: [],
    }),
};

// ⚠ 실물 턴을 Workflow 의 단계로 나눠 실행한다(`src/workflows/session-turn.ts`). 플러그인이 `src/app/.well-known/workflow` 에 단계의 창구를 지어 넣고,
//    턴을 넘기는 포트는 `KERNEL_DURABLE=workflow` 일 때만 넣는다(`instrumentation.ts`). 넣지 않으면 턴은 지금처럼 한 서버에서 실행된다
export default withWorkflow(nextConfig);
