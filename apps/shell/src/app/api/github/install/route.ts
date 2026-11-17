import { githubInstallUrl } from "@os-playground/kernel";

import { paths } from "@/lib/paths";

import { asPerson } from "../../_lib/kernel";

/**
 * 깃허브의 설치 화면으로 보낸다(2026-11-08). 조직 소유자만 간다. `state` 에 조직과 사람을 서명해 담고, 깃허브가 콜백(`/api/github/callback`)으로 돌려준다.
 * ⚠ 창으로 돌아오는 주소는 경로만 적는다. 요청 주소의 호스트는 프록시 뒤에서 브라우저가 연 호스트와 달라 로그인 쿠키를 잃는다.
 */
export const GET = asPerson(async (_request, _context: object, kernel): Promise<Response> =>
{
    const started = githubInstallUrl(kernel);

    return started.kind === "redirect"
        ? Response.redirect(started.url, 303)
        : new Response(null, { status: 303, headers: { location: `${paths.github()}?result=${started.kind}` } });
});
