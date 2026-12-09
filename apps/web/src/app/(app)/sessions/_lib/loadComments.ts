import { Schema } from "effect";

import { EMPTY_COMMENTS_VERSION } from "@os-playground/kernel";

import { GET as threadsGet } from "@/app/api/sessions/[id]/comments/route";
import { GET as versionGet } from "@/app/api/sessions/[id]/comments/version/route";
import { threadsOf, Version, type CommentsSnapshot } from "@/lib/commentsApi";
import { paths } from "@/lib/paths";

import { readRoute } from "../../_lib/route";

/**
 * 세션의 앱 화면 댓글이 처음 그리는 값(2026-11-12). 서버 컴포넌트가 창구를 그대로 호출해 읽고 무대(`WidgetStage`)에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 * 스레드는 해결한 것까지 모두 읽고 거르기는 화면에서 한다(`threadsInView`).
 *
 * ⚠ **버전을 먼저 읽고 스레드를 읽는다.** 그사이 바뀐 것은 읽은 스레드에 들거나, 다음 신호가 이 버전과 다르다고 알려 다시 그리게 한다.
 *    반대로 읽으면 옛 스레드에 새 버전이 붙어 그 변화를 놓친다. 같이 읽어 버전이 더 늦으면 안 된다.
 * ⚠ 읽지 못하면(볼 수 없는 세션) 스레드는 비고 버전이 없다. 버전이 없으면 화면은 신호를 구독하지 않는다.
 * ⚠ 버전이 스레드 없는 세션의 값(`EMPTY_COMMENTS_VERSION`)이면 목록을 읽지 않는다. 앱 화면이 없는 세션이 대부분이라 첫 읽기를 하나 던다.
 */
export const loadComments = async (id: string): Promise<CommentsSnapshot> =>
{
    const version = await readRoute(Version, versionGet, paths.sessionCommentsVersionApi(id), { params: { id } });

    if (version.ok && version.value.version === EMPTY_COMMENTS_VERSION)
    {
        return { threads: [], version: version.value.version };
    }

    const threads = await readRoute(Schema.Unknown, threadsGet, `${paths.sessionCommentsApi(id)}?resolved=1`, { params: { id } });

    return {
        threads: threads.ok ? threadsOf(threads.value) : [],
        version: version.ok && threads.ok ? version.value.version : undefined,
    };
};
