import { jarOf, kernelEnv, signOut } from "@os-playground/kernel";

import { withCookies } from "../../_lib/kernel";

/** 나간다. 세션 쿠키와 조직 쿠키를 삭제한다. 들어와 있지 않아도 같은 답이다 */
export async function POST(request: Request): Promise<Response>
{
    return withCookies({ ok: true }, signOut(jarOf(request.headers.get("cookie")), kernelEnv()));
}
