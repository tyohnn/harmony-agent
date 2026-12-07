import { asSignedIn } from "../../_lib/kernel";

/**
 * 들어온 사람의 이름과 이메일. 온보딩(`/welcome`)이 이름 칸을 미리 채운다.
 *
 * ⚠ 아직 어느 조직의 구성원도 아닌 사람이 호출하므로 세션만 본다(`asSignedIn`). 세션이 없으면 401 이다.
 * ⚠ Supabase 어댑터의 이름은 아직 조직이 없으면 이메일의 앞부분이다(`whoIs`).
 */
export const GET = asSignedIn(async (_request, _context: unknown, { person }): Promise<Response> =>
    Response.json({ name: person.name, email: person.email ?? null }));
