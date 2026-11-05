import type { NextConfig } from "next";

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
    // ⚠ pg 도 묶지 않는다. 고르는 네이티브 모듈(pg-native)을 찾다가 빌드가 경고로 덮인다
    serverExternalPackages: ["@anthropic-ai/claude-agent-sdk", "pg"],

    // ⚠ Cache Components 를 처음부터 켠다. 요청 데이터를 <Suspense> 밖에서 읽으면 빌드가 실패한다.
    cacheComponents: true,

    // ⚠ `next dev` 가 이 폴더의 CLAUDE.md 에 제 안내를 덧붙이지 않게 한다. 이 폴더의 규약은 사람이 쓴 CLAUDE.md 하나다
    agentRules: false,
};

export default nextConfig;
