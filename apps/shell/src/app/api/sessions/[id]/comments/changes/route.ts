import { widgetCommentsVersion } from "@os-playground/kernel";

import { changeStream } from "../../../../_lib/changeStream";
import { asPerson } from "../../../../_lib/kernel";

/** 알림이 몰려도 버전을 다시 보는 간격(ms). 댓글은 에이전트의 답이 달리자마자 서야 해서 채널보다 짧다. 버전은 스레드 줄 하나의 지문이라 싸다 */
const GAP_MS = 250;

/**
 * 그 세션의 화면 댓글이 바뀌었다는 신호(SSE, 2026-11-12). 화면은 그린 스레드 줄의 버전(`?since=`)을 싣고 열고, 서버가 지금 버전이 그와 다를 때마다 새 버전을 한 줄 보낸다.
 * 신호를 받은 화면은 그 세션의 댓글만 다시 읽는다(`lib/commentsRead.ts`). 채널의 신호 창구(`/api/channels/[kind]/[id]/changes`)와 같은 방식이다(`changeStream`).
 *
 * ⚠ **값을 싣지 않고 버전만 보낸다.** 스레드는 늘 서버 컴포넌트가 창구(`GET …/comments`)로 읽는다.
 * ⚠ 판정은 버전 창구(`GET …/comments/version`)와 같은 커널의 `widgetCommentsVersion` 이 한다. 볼 수 없는 세션은 404 라 흐름을 열지 않고(`EventSource` 는 더 붙지 않는다),
 *    열어 둔 사이에 볼 수 없게 되면 「없음」 버전으로 바뀌어 화면이 다시 그린다. 남의 대화의 댓글이 늘었는지는 엿보지 못한다.
 * ⚠ 스레드 · 댓글 · 해결 · 지움과 에이전트의 답이 달리는 쓰기가 그 조직의 알림을 내므로(커널의 `CHANNEL_WRITES`), 그 알림이 올 때만 버전을 다시 본다.
 */
export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;

    if ((await widgetCommentsVersion(id, kernel)) === undefined)
    {
        return Response.json({ error: "이 대화의 댓글을 볼 수 없어요." }, { status: 404 });
    }

    return changeStream(request, kernel, async () => (await widgetCommentsVersion(id, kernel)) ?? "missing", `comments:${id}`, GAP_MS);
});
