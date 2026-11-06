import { connection } from "next/server";

import { kernelEnv, publicJwks } from "@os-playground/kernel";

/**
 * 채널의 신원 증서를 확인할 공개 열쇠들(JWKS). 채널의 신원을 받는 앱의 인가 서버는 우리 창을 발급자로 등록하면서 이 주소를 적고, 증서 머리의
 * `kid` 로 열쇠를 고른다(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
 *
 * ⚠ 사람의 쿠키 없이 들어오는 창구다. 공개 열쇠만 싣는다. 열쇠를 돌리는 동안에는 앞선 열쇠(`KERNEL_ASSERTION_KEY_PREVIOUS`)도 싣는다.
 */
export async function GET(): Promise<Response>
{
    await connection();

    return Response.json(publicJwks(kernelEnv().root), { headers: { "cache-control": "public, max-age=300" } });
}
