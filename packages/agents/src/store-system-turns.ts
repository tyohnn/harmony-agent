import { Schema } from "effect";

import { SYSTEM_PATHS, type Principal } from "./identity";

/**
 * Store 포트 가운데 `os` 창구의 턴 DB(2026-11-06). 실물 턴 하나가 시스템 도구의 창구를 열면 그 턴을 여기에 적고, 창구는 어느 인스턴스가
 * 요청을 받아도 이 DB 로 판정한다. `Store` 가 이 포트를 함께 든다.
 *
 * 턴을 연 인스턴스와 창구의 요청을 받는 인스턴스가 다를 수 있어서(Workflow SDK 의 단계,
 * `docs/decisions/2026-11-06-에이전트의-턴은-Workflow-SDK-의-단계로-나눠-실행하고-durable-harness-는-쓰지-않는다.md`) 프로세스의 메모리에 두지 않는다.
 *
 * ⚠ **턴은 커널의 세션 아래에 선다.** 그 조직의 세션이 아니면 적지 않고, 다른 조직 · 다른 세션의 번호로 찾으면 없는 것으로 답한다. 세션을 삭제하면 함께 삭제된다.
 * ⚠ **만료가 지난 턴은 없는 것이다.** 턴이 끝나 삭제하지 못했을 때(함수가 죽었을 때) 창구가 그 턴을 받는 시간을 줄인다.
 * ⚠ **훅으로 알린 호출(`expectSystemCall`)은 한 번만 꺼낸다(`takeSystemCall`).** 사람에게 묻는 동안(`held`)은 꺼내지 않고, 견줄 키가 다르면 꺼내지 않는다.
 *    두 요청이 같은 호출을 함께 꺼내도 하나만 `true` 다.
 * ⚠ **사람의 허락(`approveSystemCall`)도 하나가 호출 하나에만 쓰인다(`takeSystemApproval`).** 같은 키로 둘을 허락했으면 둘을 꺼낼 수 있다.
 */
export interface SystemTurnRecord
{
    readonly turnId: string;
    readonly sessionId: string;
    /** 그 세션을 연 고용한 에이전트. 처리기는 이 고용한 에이전트의 자격으로 호출한다 */
    readonly instanceId: string;
    /** 그 턴에 준 도구의 이름(`drive.write` 꼴) */
    readonly tools: ReadonlyArray<string>;
    /** 턴을 시작한 이. 창구가 처리기를 호출할 설정을 이것으로 다시 짓는다 */
    readonly principal: Principal;
    readonly expiresAt: string;
}

export interface SystemTurnStore
{
    /** 턴 하나를 적는다. 그 조직의 세션이 아니면 적지 않고 `false` 다 */
    openSystemTurn(tenantId: string, turn: SystemTurnRecord): Promise<boolean>;
    /** 그 세션의 실행되는 턴. 없거나 만료가 지났거나 다른 세션 · 조직의 턴이면 `undefined` 다 */
    getSystemTurn(tenantId: string, sessionId: string, turnId: string, now: Date): Promise<SystemTurnRecord | undefined>;
    /** 턴을 삭제한다. 그 턴의 호출과 허락도 함께 삭제한다 */
    closeSystemTurn(tenantId: string, turnId: string): Promise<void>;
    /** 훅으로 알린 호출을 적는다. `held` 면 처음부터 붙든 채로 적는다. 같은 번호를 다시 적으면 키와 붙들었는지를 바꾼다 */
    expectSystemCall(tenantId: string, turnId: string, toolUseId: string, key: string | undefined, held: boolean): Promise<void>;
    /** 사람에게 묻는 동안 그 호출을 붙들거나(`true`) 푼다(`false`). 적은 적 없는 호출이면 아무것도 하지 않는다 */
    holdSystemCall(tenantId: string, turnId: string, toolUseId: string, held: boolean): Promise<void>;
    /** 거절되거나 끝난 호출을 삭제한다 */
    settleSystemCall(tenantId: string, turnId: string, toolUseId: string): Promise<void>;
    /**
     * 창구에 온 호출이 적어 둔 호출이면 삭제하고 `true` 다. 붙든 호출이면 `false` 이고, `key` 가 있으면 적어 둔 키와 같아야 한다. `key` 가 없으면(입력이 도구의
     * 모양에 맞지 않으면) 키를 견주지 않는다. 처리기가 그 입력을 거절하기 때문이다.
     */
    takeSystemCall(tenantId: string, turnId: string, toolUseId: string, key: string | undefined): Promise<boolean>;
    /** 사람이 허락한 호출 하나를 그 키로 적는다 */
    approveSystemCall(tenantId: string, turnId: string, key: string): Promise<void>;
    /** 그 키의 허락이 있으면 하나를 삭제하고 `true` 다 */
    takeSystemApproval(tenantId: string, turnId: string, key: string): Promise<boolean>;
}

const PrincipalSchema = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("person"), userId: Schema.String, role: Schema.Literals(["owner", "member"]), name: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("system"), via: Schema.Literals(SYSTEM_PATHS) }),
]);

const decodePrincipal = Schema.decodeUnknownOption(PrincipalSchema);

/** DB 에 적힌 턴의 주인을 다시 읽는다. 모양이 맞지 않으면 `undefined` 다. Postgres DB 가 `jsonb` 칸을 읽을 때 쓴다 */
export const principalOf = (value: unknown): Principal | undefined =>
{
    const decoded = decodePrincipal(value);

    return decoded._tag === "Some" ? decoded.value : undefined;
};
