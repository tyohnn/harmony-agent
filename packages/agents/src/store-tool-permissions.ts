import type { ToolPermission, ToolPermissionChange } from "@os-playground/apps";

/**
 * Store 포트 가운데 커넥터의 도구 권한(2026-11-08). 조직 하나 · 앱 하나 · 도구 하나에 한 줄이다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 줄이 없으면 정하지 않은 도구다(읽기는 묻지 않고 쓰기는 대화의 권한 방식을 따른다). 줄을 삭제하는 것이 「기본으로 되돌리기」다.
 * ⚠ 앱 번호는 설치한 앱의 외래 키가 아니다. 앱을 삭제하면 커널이 `deleteToolPermissions` 로 함께 삭제한다.
 */
export interface ToolPermissionStore
{
    /** 앱 하나의 줄을 도구 이름 차례로 나열한다 */
    listToolPermissions(tenantId: string, appId: string): Promise<ReadonlyArray<ToolPermission>>;
    /** 조직의 모든 앱의 줄. 에이전트 화면이 한 번에 읽는다 */
    listTenantToolPermissions(tenantId: string): Promise<ReadonlyArray<ToolPermission>>;
    /** 도구마다 정책을 적거나(`policy`) 삭제한다. 한 번에 적고 바뀐 뒤의 그 앱의 줄을 돌려준다. `by` 는 고친 사람 */
    changeToolPermissions(tenantId: string, appId: string, changes: ReadonlyArray<ToolPermissionChange>, now: string, by?: string): Promise<ReadonlyArray<ToolPermission>>;
    /** 앱의 줄을 모두 삭제한다. 삭제한 수를 돌려준다 */
    deleteToolPermissions(tenantId: string, appId: string): Promise<number>;
}
