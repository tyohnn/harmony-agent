import type { NextConfig } from "next";

const nextConfig: NextConfig =
{
    // 워크스페이스 패키지는 raw TS 로 소비한다(빌드 산출물이 없다).
    // ⚠ `@os-playground/blocks` 를 빠뜨리면 오류 없이 블록의 스타일만 빈다. `globals.css` 의 `@source` 와 짝이다
    transpilePackages: [
        "@os-playground/shared",
        "@os-playground/ui",
        "@os-playground/blocks",
    ],

    // ⚠ Cache Components 를 처음부터 켠다. 요청 데이터를 <Suspense> 밖에서 읽으면 빌드가 실패한다.
    cacheComponents: true,
};

export default nextConfig;
