/**
 * Next 가 미들웨어의 matcher 를 정규식으로 짓는 함수(빌드가 쓴다). 실행 시에는 내보내지만 타입에는 없어, 시험(`proxy.test.ts`)이 쓰는 꼴만 적는다.
 */
declare module "next/dist/build/analysis/get-page-static-info"
{
    export function getMiddlewareMatchers(matcher: string | ReadonlyArray<string>, nextConfig: object): ReadonlyArray<{ readonly regexp: string }>;
}
