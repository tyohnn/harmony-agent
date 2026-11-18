import { connection } from "next/server";

import { kernelEnv, publicJwks } from "@os-playground/kernel";

/**
 * 에이전트의 증서를 확인할 공개 키들(JWKS). 소유자가 배포된 에이전트를 앱에 등록할 때 이 주소를 `jwks_uri` 로 건네고, 앱의 인가 서버는 증서 머리의 `kid` 로
 * 키를 선택해 서명을 확인한다(`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`).
 *
 * ⚠ 사람의 쿠키 없이 들어오는 창구다. 공개 키만 싣는다. 키를 교체하는 동안에는 앞선 키(`KERNEL_ASSERTION_KEY_PREVIOUS`)도 싣는다.
 */
export async function GET(): Promise<Response>
{
    await connection();

    return Response.json(publicJwks(kernelEnv().root), { headers: { "cache-control": "public, max-age=300" } });
}
