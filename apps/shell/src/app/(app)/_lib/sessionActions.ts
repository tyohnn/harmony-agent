"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import type { Answers, Decision } from "@os-playground/session";

import { DELETE as sessionDelete, PATCH as sessionPatch } from "@/app/api/sessions/[id]/route";
import { POST as donePost } from "@/app/api/sessions/[id]/done/route";
import { POST as interruptPost } from "@/app/api/sessions/[id]/interrupt/route";
import { POST as messagesPost } from "@/app/api/sessions/[id]/messages/route";
import { POST as permissionsPost } from "@/app/api/sessions/[id]/permissions/route";
import { DELETE as queueDelete, POST as queuePost } from "@/app/api/sessions/[id]/queue/[queueId]/route";
import { POST as questionsPost } from "@/app/api/sessions/[id]/questions/route";
import { POST as taskStopPost } from "@/app/api/sessions/[id]/tasks/[taskId]/stop/route";
import { POST as threadsPost } from "@/app/api/sessions/[id]/threads/route";
import { POST as sessionsPost } from "@/app/api/sessions/route";
import { PUT as togglesPut } from "@/app/api/me/toggles/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import type { OutgoingDraft } from "@/lib/sessionApi";
import type { ToggleKind } from "@/lib/toggles";

import { readRoute } from "./route";

/**
 * 세션 태그의 바꾸기(Server Action, 2026-11-12). 검색 다이얼로그의 「고정」 · 「고정 해제」가 `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 인자는 브라우저가 보낸 값이라
 *    창구의 몸에 담아 관문 · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 같은 경로를 지나게 한다.
 * ⚠ 실패해도 `refresh()` 한다. 그사이 세션이 삭제됐을 수 있어 서버가 다시 그려야 맞다.
 */
export async function pinSessionAction(sessionId: string, pinned: boolean): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, sessionPatch, paths.sessionApi(sessionId), { method: "PATCH", params: { id: sessionId }, body: { pinned } });

    refresh();

    return sent;
}

const Started = Schema.Struct({ id: Schema.String });

/**
 * 딥링크 「앱 열기」의 「새 세션에서 열기」. 첫 메시지만 보내 새 세션을 연다. 답의 번호로 화면이 세션으로 옮겨 가므로 다시 그리지 않는다.
 *
 * ⚠ 사람이 버튼을 눌러야 세션이 열린다. 남이 보낸 링크 하나로 사람의 이름으로 말이 나가지 않는다.
 */
export async function startSessionAction(text: string): Promise<Sent<typeof Started.Type>>
{
    return readRoute(Started, sessionsPost, paths.sessionsApi(), { method: "POST", params: {}, body: { text } });
}

/**
 * 세션 화면의 바꾸기(Server Action, 2026-11-12). 화면은 `startTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **세션 화면은 이벤트(SSE)로 그려진다.** 말 보내기 · 승인 · 대기열 · 멈추기는 이벤트가 화면을 맞추므로 `refresh()` 를 호출하지 않는다(전체를 다시 그리지 않는다).
 *    서버가 그린 값(제목)이 바뀌는 이름 바꾸기만 `refresh()` 한다. 보관 · 삭제는 화면을 떠나므로 호출하지 않는다.
 * ⚠ 실패는 창구의 답 그대로 돌려준다(403 `not-starter` · 404 · 409). 화면이 상태 번호로 경우를 나눈다.
 * ⚠ **첨부가 있는 말은 이 경로로 가지 않는다.** 첨부는 base64 로 몸에 담겨 액션의 몸 한도(1MB)와 Vercel 의 4.5MB 를 넘으므로 브라우저가 창구를 그대로 호출한다(`components/session/sendDraft.ts`).
 */
const Said = Schema.Struct({ result: Schema.Literals(["sent", "queued"]) });

/** 세션에 이어 말한다. 실행되는 턴이 있으면 `queued`(202)로 대기열에 선다 */
export async function sendMessageAction(sessionId: string, draft: OutgoingDraft): Promise<Sent<typeof Said.Type>>
{
    return readRoute(Said, messagesPost, paths.messagesApi(sessionId), { method: "POST", params: { id: sessionId }, body: draft });
}

/** 받는 이에게 첫 메시지를 보내 새 세션을 연다. 답의 번호로 화면이 옮겨 가므로 다시 그리지 않는다 */
export async function startSessionWithDraftAction(draft: OutgoingDraft): Promise<Sent<typeof Started.Type>>
{
    return readRoute(Started, sessionsPost, paths.sessionsApi(), { method: "POST", params: {}, body: draft });
}

/** 권한 질문에 답한다 */
export async function answerPermissionAction(sessionId: string, requestId: string, decision: Decision): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, permissionsPost, paths.permissionsApi(sessionId), { method: "POST", params: { id: sessionId }, body: { requestId, decision } });
}

/** 객관식 질문에 답한다. `answers` 를 주지 않으면 건너뛴 것이다 */
export async function answerQuestionAction(sessionId: string, requestId: string, answers: Answers | undefined): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, questionsPost, paths.questionsApi(sessionId), { method: "POST", params: { id: sessionId }, body: { requestId, ...(answers === undefined ? {} : { answers }) } });
}

/** 실행되는 턴을 멈춘다 */
export async function interruptAction(sessionId: string): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, interruptPost, paths.interruptApi(sessionId), { method: "POST", params: { id: sessionId } });
}

/** 대기열의 말을 지금 보낸다 */
export async function sendQueuedNowAction(sessionId: string, queueId: string): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, queuePost, paths.queueApi(sessionId, queueId), { method: "POST", params: { id: sessionId, queueId } });
}

/** 대기열의 말을 뺀다 */
export async function removeQueuedAction(sessionId: string, queueId: string): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, queueDelete, paths.queueApi(sessionId, queueId), { method: "DELETE", params: { id: sessionId, queueId } });
}

/** 백그라운드 작업 하나를 멈춘다. 이미 끝났거나 모르는 작업이면 404 다 */
export async function stopTaskAction(sessionId: string, taskId: string): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, taskStopPost, paths.taskStopApi(sessionId, taskId), { method: "POST", params: { id: sessionId, taskId } });
}

/** 세션의 이름을 바꾼다. 제목은 서버가 그리므로 끝나면 `refresh()` 한다 */
export async function renameSessionAction(sessionId: string, title: string): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, sessionPatch, paths.sessionApi(sessionId), { method: "PATCH", params: { id: sessionId }, body: { title } });

    refresh();

    return sent;
}

/** 세션을 보관한다. 화면이 세션 목록으로 옮겨 가므로 다시 그리지 않는다 */
export async function archiveSessionAction(sessionId: string): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, sessionPatch, paths.sessionApi(sessionId), { method: "PATCH", params: { id: sessionId }, body: { archived: true } });
}

/** 세션을 삭제한다. 화면이 세션 목록으로 옮겨 가므로 다시 그리지 않는다 */
export async function deleteSessionAction(sessionId: string): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, sessionDelete, paths.sessionApi(sessionId), { method: "DELETE", params: { id: sessionId } });
}

/** DM 의 답에서 스레드를 연다. 연 스레드의 번호로 화면이 옮겨 간다 */
export async function openDmThreadAction(sessionId: string, text: string, turn: number): Promise<Sent<typeof Started.Type>>
{
    return readRoute(Started, threadsPost, paths.sessionThreadsApi(sessionId), { method: "POST", params: { id: sessionId }, body: { text, turn } });
}

/** DM 스레드의 「완료하기」. 끝남은 그 스레드의 이벤트(`thread.completed`)로 화면에 닿는다 */
export async function completeDmThreadAction(threadId: string): Promise<Sent<unknown>>
{
    return readRoute(Schema.Unknown, donePost, paths.sessionDoneApi(threadId), { method: "POST", params: { id: threadId } });
}

/**
 * DM · 첫 메시지 화면의 「+」 메뉴에서 커넥터 · 스킬 하나를 켜거나 끈다(`useToggles`). 켜짐은 서버가 그려 넘기는 값이라 끝나면 `refresh()` 한다.
 * 실패해도 `refresh()` 한다. 그사이 배포나 커넥터가 바뀌었을 수 있어 서버가 다시 그려야 맞다.
 */
export async function saveToggleAction(instanceId: string, item: { readonly kind: ToggleKind; readonly id: string }, on: boolean): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, togglesPut, paths.togglesApi(), { method: "PUT", params: {}, body: { instanceId, kind: item.kind, id: item.id, on } });

    refresh();

    return sent;
}
