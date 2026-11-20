import type { PermissionRule } from "./permission-rule";

/**
 * Store 포트 가운데 「항상 허용」의 규칙(2026-11-11,
 * `docs/decisions/2026-11-11-턴은-작업-폴더의-설정을-읽지-않고-항상-허용은-DB에-자리와-사람마다-둔다.md`). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ **줄은 (조직, 자리, 허락한 사람, 규칙)마다 하나다.** 자리는 실행기의 자리 이름이다(`<고용한 에이전트>/dm:<사람>` · `<고용한 에이전트>/team:<팀>` · `<고용한 에이전트>/project:<프로젝트>`,
 *    고용한 에이전트 없는 세션은 `session/<세션>`). 같은 자리라도 사람이 다르면 줄이 따로라, 한 사람이 허락한 규칙이 다른 사람의 턴에 읽히지 않는다.
 * ⚠ DB 는 적고 읽기만 한다. 받을 규칙의 모양은 도메인의 `allowRulesOf` 가, 어느 턴에 싣는지는 커널이 정한다.
 * ⚠ 자리와 사람은 외래 키가 아니다. 고용한 에이전트는 삭제하지 않고 보관만 하므로 고용한 에이전트의 자리에 적은 줄은 남는다. 고용한 에이전트 없는 세션의 자리(`session/<세션>`)는 그 세션을
 *    삭제할 때 커널이 `forgetPermissionRules` 로 함께 삭제한다. 구성원을 빼면 그 사람의 줄을 그 조직에서 모두 삭제한다(`forgetPersonPermissionRules`).
 * ⚠ 사람이 제 규칙을 보고 거두는 화면(2026-11-11)은 사람 하나의 줄만 읽고 삭제한다. 남의 줄을 가리키는 메서드는 두지 않는다.
 */
export interface StoredPermissionRule extends PermissionRule
{
    readonly tenantId: string;
    readonly seat: string;
    readonly userId: string;
    readonly createdAt: string;
}

export interface PermissionRuleStore
{
    /** 그 자리에서 그 사람이 허락한 규칙을 적는다. 이미 적힌 규칙은 그대로 둔다(처음 적은 때가 남는다) */
    rememberPermissionRules(tenantId: string, seat: string, userId: string, rules: ReadonlyArray<PermissionRule>, now: string): Promise<void>;
    /** 그 자리에서 그 사람이 허락한 규칙. 적은 차례이고, 같은 때에 적은 것은 도구 이름 · 규칙 글의 턴이다 */
    listPermissionRules(tenantId: string, seat: string, userId: string): Promise<ReadonlyArray<PermissionRule>>;
    /** 그 자리의 규칙을 허락한 사람을 가리지 않고 모두 삭제한다. 삭제한 수를 돌려준다 */
    forgetPermissionRules(tenantId: string, seat: string): Promise<number>;
    /** 그 조직에서 그 사람이 허락한 규칙 모두. 적은 차례이고, 같은 때에 적은 것은 자리 · 도구 이름 · 규칙 글의 턴이다 */
    listPersonPermissionRules(tenantId: string, userId: string): Promise<ReadonlyArray<StoredPermissionRule>>;
    /** 그 자리에서 그 사람이 허락한 규칙 하나를 삭제한다. 없으면 `false` 다 */
    forgetPermissionRule(tenantId: string, seat: string, userId: string, rule: PermissionRule): Promise<boolean>;
    /** 그 조직에서 그 사람이 허락한 규칙을 자리를 가리지 않고 모두 삭제한다. 삭제한 수를 돌려준다 */
    forgetPersonPermissionRules(tenantId: string, userId: string): Promise<number>;
}
