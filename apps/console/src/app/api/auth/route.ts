import { connection } from "next/server";

import { authKind, kernelEnv, SEED_PASSWORD, seedAccounts } from "@os-playground/kernel";

/**
 * 로그인 화면이 묻는 것. 어느 인증 어댑터인지(`local` · `supabase` · `closed`)와, 로컬 어댑터일 때만 시드 계정과 그 비밀번호를 준다.
 *
 * ⚠ 시드의 비밀번호는 저장소에 있는 로컬 개발용이다. 로컬 어댑터는 Vercel 에서 켜지지 않으므로 배포한 창은 이 값을 내주지 않는다.
 */
export async function GET(): Promise<Response>
{
    await connection();

    const adapter = authKind(kernelEnv());

    return Response.json(adapter === "local"
        ? { adapter, seeds: seedAccounts().map((account) => ({ email: account.email, name: account.name })), seedPassword: SEED_PASSWORD }
        : { adapter, seeds: [] });
}
