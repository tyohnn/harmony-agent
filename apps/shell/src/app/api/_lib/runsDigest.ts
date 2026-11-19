import { channelDigest, type RouteBody } from "./channelDigest";

/**
 * 배포된 에이전트의 실행 기록 창구(`GET /api/instances/[id]/runs`)의 답을 글과 지문으로 읽는다. 실행 기록 탭의 첫 읽기(`agents/_lib/loadTabs.ts`)와
 * 신호 창구(`…/runs/changes`)가 함께 쓴다.
 *
 * ⚠ 두 곳이 같은 답으로 같은 지문을 지어야 화면이 그린 값과 신호가 맞는다. 지문을 짓는 법을 바꾸면 이 함수 하나만 고친다.
 */
export const runsBody = async (response: Response): Promise<RouteBody & { readonly digest: string }> =>
{
    const body = { status: response.status, text: await response.text() };

    return { ...body, digest: channelDigest([body]) };
};
