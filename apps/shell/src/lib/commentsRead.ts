import { Schema } from "effect";

import { threadsOf, Version, type CommentsSnapshot } from "./commentsApi";
import { paths } from "./paths";
import { send } from "./request";

/**
 * 댓글이 바뀌었다는 신호가 오면 브라우저가 그 세션의 스레드만 다시 읽는다(2026-11-12). 처음 그리는 값은 서버가 읽어 넘기고(`loadComments`), 이 읽기는 신호가 올 때만 돈다.
 *
 * ⚠ 신호마다 `router.refresh()` 로 세션 화면 전체를 다시 그리면 레이아웃과 둘레의 길(사이드바가 가리키는 쪽)까지 다시 받아 답이 늦게 선다. 댓글만 바뀐 신호에는 창구의 같은 두 읽기
 *    (버전 · 스레드)만 부른다. 서버의 첫 읽기와 같은 창구 · 같은 순서(버전을 먼저)다. 읽지 못하면(볼 수 없게 된 세션 · 연결 끊김) `undefined` 라 화면은 알던 것을 그대로 둔다.
 * ⚠ 서버가 다시 그려 새 값을 넘기면 그 값이 이긴다. 그 값이 더 늦은 읽기라면 다음 신호가 버전이 다르다고 알려 다시 읽힌다.
 */
export const readComments = async (sessionId: string): Promise<CommentsSnapshot | undefined> =>
{
    const version = await send(Version, paths.sessionCommentsVersionApi(sessionId));
    const threads = await send(Schema.Unknown, `${paths.sessionCommentsApi(sessionId)}?resolved=1`);

    return version.ok && threads.ok ? { threads: threadsOf(threads.value), version: version.value.version } : undefined;
};
