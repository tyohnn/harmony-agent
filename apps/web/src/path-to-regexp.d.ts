/**
 * Next 가 미들웨어의 matcher 를 읽을 때 쓰는 path-to-regexp(Next 안에 묶인 v6). 타입이 함께 오지 않아 시험(`proxy.test.ts`)이 쓰는 함수 하나만 적는다.
 */
declare module "next/dist/compiled/path-to-regexp"
{
    export function pathToRegexp(path: string): RegExp;
}
