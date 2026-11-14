import { Schema } from "effect";

import { GET as memoryGet } from "@/app/api/instances/[id]/memory/route";
import { GET as togglesGet } from "@/app/api/me/toggles/route";
import { GET as mentionsGet } from "@/app/api/mentions/route";
import { GET as browserGet } from "@/app/api/sessions/[id]/browser/route";
import { GET as sessionGet } from "@/app/api/sessions/[id]/route";
import { GET as threadsGet } from "@/app/api/sessions/[id]/threads/route";
import { MemoryView } from "@/lib/agentsApi";
import { Availability } from "@/lib/browserApi";
import type { CommentsSnapshot } from "@/lib/commentsApi";
import { DmThreadRows, type DmThreadRow } from "@/lib/dmThreads";
import { MentionCandidate } from "@/lib/mentions";
import { paths } from "@/lib/paths";
import { EMPTY_SUMMARY, sessionSummaryOf, type SessionSummaryView } from "@/lib/sessionSummary";
import { Toggles } from "@/lib/toggles";

import { readRoute } from "../../_lib/route";

import { loadComments } from "./loadComments";

/**
 * 세션 화면이 처음 그리는 값(2026-11-12). 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * - 세션 요약: 제목 · 연 때 · 환경 · DM 의 갈래 · 인스턴스(`GET /api/sessions/[id]`)
 * - 사이드 패널이 쓰는 값: 브라우저가 있는지 · 인스턴스의 메모리
 * - 입력칸이 쓰는 값: `@` 후보 · 「+」 메뉴의 커넥터 · 스킬(DM 과 DM 스레드만, 그 배포와의 DM 이 싣는 것)
 * - DM 의 스레드 목록(DM 만)
 * - 앱 화면의 댓글 스레드와 그 버전(`loadComments.ts`, 무대가 받는다)
 *
 * ⚠ 요약을 먼저 읽고 그 답의 인스턴스 · DM 의 갈래로 나머지를 함께 읽는다. 읽지 못한 값은 조용히 비운다(사이드 패널 · 메뉴가 없는 것으로 선다).
 *    세션이 없으면(404) 요약이 비고, 이벤트 흐름이 404 라 화면이 「세션을 찾을 수 없어요」를 그린다.
 */
export interface SessionPage
{
    readonly id: string;
    readonly summary: SessionSummaryView;
    readonly browser: boolean;
    readonly memory: MemoryView | undefined;
    readonly threads: ReadonlyArray<DmThreadRow>;
    /** `@` 후보. DM 이나 DM 스레드가 아니면 `undefined` 라 입력칸이 `@` 를 찾지 않는다 */
    readonly mentions: ReadonlyArray<MentionCandidate> | undefined;
    /** 「+」 메뉴. 이 화면에 없으면 `undefined`, 읽지 못했으면 `null` 이다 */
    readonly toggles: Toggles | null | undefined;
    /** 앱 화면의 댓글. 무대(`WidgetStage`)가 받아 화면마다 핀과 목록을 그린다 */
    readonly comments: CommentsSnapshot;
}

const Mentions = Schema.Array(MentionCandidate);

export const loadSession = async (id: string): Promise<SessionPage> =>
{
    const [summaryBody, available, comments] = await Promise.all([
        readRoute(Schema.Unknown, sessionGet, paths.sessionApi(id), { params: { id } }),
        readRoute(Availability, browserGet, paths.browserApi(id), { params: { id } }),
        loadComments(id),
    ]);
    const summary = summaryBody.ok ? sessionSummaryOf(summaryBody.value) : EMPTY_SUMMARY;
    const instanceId = summary.instanceId;
    // ⚠ 멘션 · 「+」 메뉴는 DM 과 DM 스레드에서만 싣는다(커널의 `mention-context.ts` · `dmToggles`). 다른 세션의 입력칸은 `@` 를 찾지 않는다
    const inDm = summary.dmKind.kind !== "none";
    const [memory, mentions, toggles, threads] = await Promise.all([
        instanceId === undefined ? undefined : readRoute(MemoryView, memoryGet, paths.instanceMemoryApi(instanceId), { params: { id: instanceId } }),
        inDm ? readRoute(Mentions, mentionsGet, paths.mentionsApi(instanceId), { params: {} }) : undefined,
        inDm && instanceId !== undefined ? readRoute(Toggles, togglesGet, paths.togglesApi(instanceId), { params: {} }) : undefined,
        summary.dmKind.kind === "dm" ? readRoute(DmThreadRows, threadsGet, paths.sessionThreadsApi(id), { params: { id } }) : undefined,
    ]);

    return {
        id,
        summary,
        browser: available.ok && available.value.available,
        memory: memory?.ok === true ? memory.value : undefined,
        threads: threads?.ok === true ? threads.value : [],
        mentions: mentions === undefined ? undefined : mentions.ok ? mentions.value : [],
        toggles: toggles === undefined ? undefined : toggles.ok ? toggles.value : null,
        comments,
    };
};
