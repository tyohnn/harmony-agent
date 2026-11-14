import { completeGithubInstall } from "@os-playground/kernel";

import { paths } from "@/lib/paths";

import { asPerson } from "../../_lib/kernel";

/**
 * 깃허브의 설치 화면에서 돌아오는 콜백(2026-11-08). 깃허브 앱 설정의 Callback URL 이 이 주소이고 「설치할 때 사용자 인가 요청」을 켜 두어 `code` 가 함께 온다.
 * 커널이 `state` · 소유자 · 설치한 사람이 그 설치에 닿는지를 본 뒤 조직에 붙인다. 결과는 깃허브 화면의 `?result=` 로 알린다. 돌아가는 주소는 경로만 적는다(설치 창구와 같은 이유).
 */
export const GET = asPerson(async (request, _context: object, kernel): Promise<Response> =>
{
    const query = new URL(request.url).searchParams;
    const outcome = await completeGithubInstall({ installationId: query.get("installation_id"), code: query.get("code"), state: query.get("state") }, kernel);

    return new Response(null, { status: 303, headers: { location: `${paths.github()}?result=${outcome.kind}` } });
});
