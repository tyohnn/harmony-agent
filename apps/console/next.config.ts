import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";

import type { NextConfig } from "next";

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
 * 개발자 콘솔(7d). 창(`apps/shell`)과 같은 커널 · DB 를 쓰고 같은 로그인 쿠키를 읽는다.
 *
 * ⚠ 앱 화면의 샌드박스 프록시는 두지 않는다. 대화 안의 앱 화면은 창의 몫이다.
 */
const nextConfig: NextConfig =
{
    // 워크스페이스 패키지는 raw TS 로 소비한다(빌드 산출물이 없다). `globals.css` 의 `@source` 와 짝이다
    transpilePackages: [
        "@os-playground/shared",
        "@os-playground/ui",
        "@os-playground/blocks",
        "@os-playground/session",
        "@os-playground/kernel",
        "@os-playground/agents",
        "@os-playground/apps",
        "@os-playground/store",
        "@os-playground/higgs",
    ],

    // ⚠ Agent SDK 와 pg 는 묶지 않는다(창의 `next.config.ts` 와 같은 이유)
    serverExternalPackages: ["@anthropic-ai/claude-agent-sdk", "pg"],

    cacheComponents: true,

    // ⚠ Partial Prefetching 은 아직 켜지 않는다. `<Link prefetch>` 가 지금처럼 동적 데이터까지 미리 받는다. 적지 않으면 빌드가 경고한다
    partialPrefetching: false,

    // ⚠ `next dev` 가 이 폴더의 CLAUDE.md 에 제 안내를 덧붙이지 않게 한다
    agentRules: false,

    // ⚠ 창을 `127.0.0.1` 로 열면 dev 리소스(HMR)가 다른 출처로 막혀 화면이 hydrate 되지 않는다(로그인 단추가 반응하지 않는다). README 의 주소와 맞춘다
    allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
