import { widgetCommentsVersion } from "@os-playground/kernel";

import { commentsFrame } from "@/lib/commentsApi";
import { paths } from "@/lib/paths";

import { GET as threadsGet } from "../route";
import { GET as versionGet } from "../version/route";
import { changeStream } from "../../../../_lib/changeStream";
import { asPerson } from "../../../../_lib/kernel";

/** 알림이 몰려도 버전을 다시 보는 간격(ms). 댓글은 에이전트의 답이 달리자마자 서야 해서 채널보다 짧다. 버전은 스레드 줄 하나의 지문이라 싸다 */
const GAP_MS = 250;

/**
 * 그 세션의 화면 댓글이 바뀌었다는 신호(SSE, 2026-11-12). 화면은 그린 스레드 줄의 버전(`?since=`)을 싣고 열고, 서버가 지금 버전이 그와 다를 때마다
 * 새 버전과 스레드 줄을 한 줄(`{ version, threads }`) 보낸다. 채널의 신호 창구(`/api/channels/[kind]/[id]/changes`)와 같은 방식이다(`changeStream`).
 *
 * ⚠ **다른 신호와 달리 값(스레드 줄)을 싣는다.** 받은 쪽이 따로 창구를 부르면 차례가 끝난 직후 서버가 다시 그리는 요청들과 연결 · 서버를 두고 다퉈 에이전트의 답이 몇 초 늦게 섰다.
 *    값은 창구의 처리기(`GET …/comments/version` · `GET …/comments`)를 들어온 사람의 쿠키로 그대로 불러 짓는다. 보는 판정은 서버의 첫 읽기와 한 길이다(버전을 먼저 읽는다).
 * ⚠ 볼 수 없는 세션은 404 라 흐름을 열지 않고(`EventSource` 는 더 붙지 않는다), 열어 둔 사이에 볼 수 없게 되면 버전이 `null` 인 빈 줄이 가 화면이 신호를 거둔다.
 *    남의 대화의 댓글이 늘었는지는 엿보지 못한다.
 * ⚠ 스레드 · 댓글 · 해결 · 지움과 에이전트의 답이 달리는 쓰기가 그 조직의 알림을 내므로(커널의 `CHANNEL_WRITES`), 그 알림이 올 때만 버전을 다시 본다.
 */
export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;

    if ((await widgetCommentsVersion(id, kernel)) === undefined)
    {
        return Response.json({ error: "이 대화의 댓글을 볼 수 없어요." }, { status: 404 });
    }

    const cookie = request.headers.get("cookie") ?? "";
    const call = (handler: (request: Request, context: { readonly params: Promise<{ id: string }> }) => Promise<Response>, path: string): Promise<Response> =>
        handler(new Request(new URL(path, request.url), { headers: { cookie } }), { params: Promise.resolve({ id }) });

    const read = async (): Promise<{ readonly digest: string; readonly data: string }> =>
    {
        // ⚠ 버전을 먼저 읽고 스레드를 읽는다. 그사이 바뀐 것은 읽은 스레드에 들거나 다음 신호가 이 버전과 다르다고 알린다
        const version = await call(versionGet, paths.sessionCommentsVersionApi(id));

        if (!version.ok)
        {
            return { digest: "missing", data: commentsFrame(undefined, undefined) };
        }

        const known: unknown = await version.json().catch(() => null);
        const text = typeof known === "object" && known !== null && "version" in known && typeof known.version === "string" ? known.version : undefined;
        const listed = await call(threadsGet, `${paths.sessionCommentsApi(id)}?resolved=1`);

        return text === undefined || !listed.ok
            ? { digest: "missing", data: commentsFrame(undefined, undefined) }
            : { digest: text, data: commentsFrame(text, await listed.json().catch(() => null)) };
    };

    return changeStream(request, kernel, read, `comments:${id}`, GAP_MS);
});
