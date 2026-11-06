import type { NextConfig } from "next";

/**
 * 개발자 콘솔(7d). 창(`apps/shell`)과 같은 커널 · 장부를 쓰고 같은 로그인 쿠키를 읽는다.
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
    ],

    // ⚠ Agent SDK 와 pg 는 묶지 않는다(창의 `next.config.ts` 와 같은 까닭)
    serverExternalPackages: ["@anthropic-ai/claude-agent-sdk", "pg"],

    cacheComponents: true,

    // ⚠ `next dev` 가 이 폴더의 CLAUDE.md 에 제 안내를 덧붙이지 않게 한다
    agentRules: false,

    // ⚠ 창을 `127.0.0.1` 로 열면 dev 리소스(HMR)가 다른 출처로 막혀 화면이 hydrate 되지 않는다(로그인 단추가 반응하지 않는다). README 의 주소와 맞춘다
    allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
