import { cookieHeader, invokeRoute, type RouteHandler } from "./route";

/**
 * 창구(`app/api/…/route.ts`)의 `GET` 을 서버 안에서 그대로 호출해 몸(JSON)을 읽는다. 셸이 첫 화면의 값(들어온 사람 · 사이드바 목록)을
 * 문서와 함께 흘려보내는 데 쓴다.
 *
 * ⚠ **창구를 다시 짜지 않고 그대로 호출한다.** 관문(`asPerson`) · 커널의 판정 · 부재(404)가 브라우저에서 호출할 때와 한 길이다. 들어온 사람의
 *    쿠키를 요청 머리에 실어 넘기므로 판정도 같다.
 * ⚠ **기다리지 않은 약속 그대로 넘긴다.** 레이아웃은 이 약속을 만들기만 하고, 값을 그리는 클라이언트 조각이 `<Suspense>` 안에서
 *    `use()` 로 읽는다. 정적 껍데기를 구울 때는 쿠키가 오지 않으므로 그 자리에 기다리는 얼굴이 구워지고, 요청 때 값이 문서에 실려 온다.
 * ⚠ 실패(401 · 403 · 5xx · 깨진 몸)는 `undefined` 다. 들이지 않는 일은 관문(`Gate`)이 하고, 화면은 값이 없으면 브라우저에서 다시 읽는다.
 *    401 · 403 · 404 는 관문의 답이라 조용히 두고, 5xx 와 예외는 서버 기록에 남긴다.
 */
export const preload = async (handler: RouteHandler<Record<string, string>>, path: string): Promise<unknown> =>
{
    const cookie = await cookieHeader();

    try
    {
        const response = await invokeRoute(cookie, handler, path, { params: {} });

        if (response.status >= 500)
        {
            console.error(`[shell] 첫 화면의 값을 창구에서 읽지 못했어요(${path} · ${response.status})`);
        }

        return response.ok ? await response.json() : undefined;
    }
    catch (error)
    {
        console.error(`[shell] 첫 화면의 값을 창구에서 읽다가 멈췄어요(${path})`, error);

        return undefined;
    }
};
