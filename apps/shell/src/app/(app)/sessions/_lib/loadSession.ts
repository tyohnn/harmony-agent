import { Schema } from "effect";

import { GET as memoryGet } from "@/app/api/instances/[id]/memory/route";
import { GET as browserGet } from "@/app/api/sessions/[id]/browser/route";
import { GET as desktopGet } from "@/app/api/sessions/[id]/desktop/route";
import { GET as sessionGet } from "@/app/api/sessions/[id]/route";
import { MemoryView } from "@/lib/agentsApi";
import { Availability } from "@/lib/browserApi";
import type { CommentsSnapshot } from "@/lib/commentsApi";
import { paths } from "@/lib/paths";
import { EMPTY_SUMMARY, sessionSummaryOf, type SessionSummaryView } from "@/lib/sessionSummary";

import { readRoute } from "../../_lib/route";

import { loadComments } from "./loadComments";

/**
 * 세션 화면이 처음 그리는 값(2026-11-12). 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * - 세션 요약: 제목 · 연 때 · 환경 · 인스턴스(`GET /api/sessions/[id]`)
 * - 사이드 패널이 쓰는 값: 브라우저가 있는지 · 인스턴스의 메모리
 * - 앱 화면의 댓글 스레드와 그 버전(`loadComments.ts`, 무대가 받는다)
 *
 * ⚠ 요약을 먼저 읽고 그 답의 인스턴스로 메모리를 읽는다. 읽지 못한 값은 조용히 비운다(사이드 패널이 없는 것으로 선다).
 *    세션이 없으면(404) 요약이 비고, 이벤트 흐름이 404 라 화면이 「세션을 찾을 수 없어요」를 그린다.
 */
export interface SessionPage
{
    readonly id: string;
    readonly summary: SessionSummaryView;
    readonly browser: boolean;
    /** 이 컴퓨터에 데스크톱 화면이 있는지(2026-11-23). 없으면 머리의 「데스크톱」 단추를 세우지 않는다 */
    readonly desktop: boolean;
    readonly memory: MemoryView | undefined;
    /** 앱 화면의 댓글. 무대(`WidgetStage`)가 받아 화면마다 핀과 목록을 그린다 */
    readonly comments: CommentsSnapshot;
}

export const loadSession = async (id: string): Promise<SessionPage> =>
{
    const [summaryBody, available, desktop, comments] = await Promise.all([
        readRoute(Schema.Unknown, sessionGet, paths.sessionApi(id), { params: { id } }),
        readRoute(Availability, browserGet, paths.browserApi(id), { params: { id } }),
        readRoute(Availability, desktopGet, paths.desktopApi(id), { params: { id } }),
        loadComments(id),
    ]);
    const summary = summaryBody.ok ? sessionSummaryOf(summaryBody.value) : EMPTY_SUMMARY;
    const instanceId = summary.instanceId;
    const memory = instanceId === undefined ? undefined : await readRoute(MemoryView, memoryGet, paths.instanceMemoryApi(instanceId), { params: { id: instanceId } });

    return {
        id,
        summary,
        browser: available.ok && available.value.available,
        desktop: desktop.ok && desktop.value.available,
        memory: memory?.ok === true ? memory.value : undefined,
        comments,
    };
};
