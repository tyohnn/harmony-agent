import type { NextRequest } from "next/server";

import { authKind, jarOf, kernelEnv, signOut } from "@os-playground/kernel";

import { supabaseConfig, supabaseOn } from "@/lib/supabase";

import { withCookies } from "../../_lib/kernel";

/**
 * 나간다. 세션 쿠키와 조직 쿠키를 삭제한다. 들어와 있지 않아도 같은 답이다.
 *
 * ⚠ Supabase 어댑터면 Auth 에 그 세션(이 기기의 새로 고침 토큰)을 끊어 달라고도 한다(`scope: "local"`). 실패해도 쿠키는 삭제한다.
 */
export async function POST(request: NextRequest): Promise<Response>
{
    const config = supabaseConfig();

    if (config !== undefined && authKind(kernelEnv()) === "supabase")
    {
        // ⚠ 끊는 동안 클라이언트가 적으려는 쿠키는 버린다. 삭제하는 쿠키는 아래의 `signOut` 이 싣는다
        await supabaseOn(config, () => request.cookies.getAll(), () => undefined).auth.signOut({ scope: "local" }).catch((error: unknown) =>
        {
            console.error("[shell] Supabase 의 세션을 끊지 못했어요", error);
        });
    }

    return withCookies({ ok: true }, signOut(jarOf(request.headers.get("cookie")), kernelEnv()));
}
