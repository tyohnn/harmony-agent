import type { AppApi } from "./consent";
import type { AppPermission } from "./manifest";

/**
 * 앱이 한 일의 기록(9단계). 앱이 서버 API 를 호출할 때마다 결과와 함께 한 줄이 DB 에 남아, 조직의 사람과 앱 개발자가 그 앱이 무엇을
 * 했는지 본다.
 *
 * | API | 언제 |
 * |---|---|
 * | `memory.*` · `drive.*` · `notify` · `schedule` | 앱이 9단계의 API 를 호출할 때. 거절된 부름도 남는다 |
 * | `conversation.read` | 앱이 읽기 API(7단계)로 대화를 읽을 때 |
 * | `widget.tool` | 화면이 앱의 도구를 호출할 때. 모델이 호출한 도구는 세션의 이벤트에 이미 남으므로 따로 적지 않는다 |
 *
 * ⚠ 기록에는 내용을 싣지 않는다. 경로 · 공간 · 도구 이름 같은 자리만 `detail` 에 남긴다. 내용은 메모리와 드라이브의 버전에 있다.
 * ⚠ DB 는 덧붙이기만 한다. 앱이나 세션을 삭제해도 기록은 남는다.
 */
export type AuditedApi = AppApi | "conversation.read" | "widget.tool";

export interface AppCall
{
    readonly id: string;
    readonly tenantId: string;
    readonly appId: string;
    readonly api: AuditedApi;
    /** 서버가 답한 HTTP 상태 */
    readonly status: number;
    /** 그 API 를 허용하는 권한. 권한이 필요 없는 부름(화면의 도구)에는 없다 */
    readonly permission?: AppPermission;
    readonly sessionId?: string;
    /** 그 세션을 연 배포된 에이전트 */
    readonly deploymentId?: string;
    readonly detail?: Readonly<Record<string, string>>;
    readonly at: string;
}

export type NewAppCall = Omit<AppCall, "tenantId">;

export type CallOutcome = "allowed" | "denied" | "failed";

/** 부름의 결과. 키가 틀렸거나(401) 권한이 없으면(403) 거절이고, 그 밖의 4xx · 5xx 는 실패다 */
export const callOutcome = (status: number): CallOutcome =>
{
    if (status < 400)
    {
        return "allowed";
    }

    return status === 401 || status === 403 ? "denied" : "failed";
};
