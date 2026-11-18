import type { NewProjectTrigger, ProjectTrigger, ProjectTriggerPatch, TriggerSubscription } from "./project-trigger";

/**
 * Store 포트 가운데 프로젝트의 트리거(2026-11-18, `project-trigger.ts`). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ DB 는 줄의 에이전트가 그 프로젝트에 더한(초대한) 에이전트인지를 지킨다. 에이전트를 빼면(`removeFromProject`) 그 줄도 함께 지운다.
 * ⚠ 웹훅 · 앱 이벤트의 서명 비밀은 줄의 칸에 싣지 않는다. 목록을 읽는 화면에 비밀이 흘러가지 않게, 사람이 「보기」를 누를 때와 서명을 확인할 때만 읽는다.
 */
export interface ProjectTriggerStore
{
    /** 그 프로젝트의 트리거. 프로젝트를 주지 않으면 조직의 모든 프로젝트의 것이다(시계가 읽는다). 만든 차례다 */
    listProjectTriggers(tenantId: string, projectId?: string): Promise<ReadonlyArray<ProjectTrigger>>;
    getProjectTrigger(tenantId: string, id: string): Promise<ProjectTrigger | undefined>;
    /** 줄을 한꺼번에 더한다. 하나라도 그 조직의 프로젝트에 더한 에이전트의 줄이 아니면 하나도 더하지 않고 `undefined` 다 */
    addProjectTriggers(tenantId: string, triggers: ReadonlyArray<NewProjectTrigger>): Promise<ReadonlyArray<ProjectTrigger> | undefined>;
    /** 켜고 끄거나 말 · 일정을 고친다. 준 칸만 바꾸고 고친 때를 적는다 */
    updateProjectTrigger(tenantId: string, id: string, patch: ProjectTriggerPatch, now: string): Promise<ProjectTrigger | undefined>;
    getProjectTriggerSecret(tenantId: string, id: string): Promise<string | undefined>;
    /** 웹훅 · 앱 이벤트 줄의 서명 비밀을 적는다(앞의 것을 덮는다). 그 조직의 줄이 아니거나 스케줄러 줄이면 `false` 다 */
    setProjectTriggerSecret(tenantId: string, id: string, secret: string): Promise<boolean>;
    /** 앱 이벤트 줄의 구독을 적는다. `null` 이면 지운다. 고친 때는 바꾸지 않는다. 그 조직의 앱 이벤트 줄이 아니면 `undefined` 다 */
    setTriggerSubscription(tenantId: string, id: string, subscription: TriggerSubscription | null): Promise<ProjectTrigger | undefined>;
    /** 실행 한 줄을 잡는다. 같은 줄의 같은 번호는 한 번만 받고, 그 조직의 줄이 아니면 받지 않는다 */
    claimTriggerRun(tenantId: string, run: { readonly triggerId: string; readonly key: string; readonly at: string }): Promise<boolean>;
}
