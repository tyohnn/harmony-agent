import createMDX from "@next/mdx";
import type { NextConfig } from "next";

// e2e 가 프로덕션 빌드를 세울 때만 넘겨 주는 값이다(`playwright.config.ts`).
const EXPOSE_TESTING_API = process.env.EXPOSE_TESTING_API === "1";


const nextConfig: NextConfig =
{
    // 워크스페이스 패키지는 raw TS 로 소비한다(빌드 산출물이 없다).
    // ⚠ `@os-playground/blocks` 를 빠뜨리면 오류 없이 블록의 스타일만 빈다. `globals.css` 의 `@source` 와 짝이다
    transpilePackages: [
        "@os-playground/shared",
        "@os-playground/ui",
        "@os-playground/blocks",
        "@os-playground/notes",
        "@os-playground/access",
    ],


    // ⚠ Cache Components 를 처음부터 켠다. 켜면 모든 라우트가 프리렌더 가능해야 하고, 요청 데이터
    //    (cookies · headers · params · searchParams)를 <Suspense> 밖에서 읽으면 빌드가 실패한다.
    //    나중에 켜면 blocking route 를 무더기로 수습해야 하므로 새 앱인 지금 켜는 편이 싸다.
    //    함께 금지되는 것: `export const dynamic | revalidate | fetchCache`, Edge runtime, static export.
    cacheComponents: true,

    // ⚠ 켜는 때에만 얹는다. false 로라도 적어 두면 빌드 로그에 「Experiments」 줄이 찍혀 배포마다 끄지 않은
    //    실험이 있는 것처럼 읽힌다.
    ...(EXPOSE_TESTING_API
        ? { experimental: { exposeTestingApiInProductionBuild: true } }
        : {}),
};

/**
 * 블로그 · 문서 · 새 소식의 본문은 저장소의 MDX 다(`src/content/`). 목록과 제목은 TS 파일이 갖고 본문만 MDX 로 불러온다.
 * ⚠ 플러그인을 더할 때는 Turbopack 이 읽을 수 있게 모듈 이름(문자열)으로 적는다.
 */
const withMDX = createMDX({});

export default withMDX(nextConfig);
