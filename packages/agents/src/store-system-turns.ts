import { Schema } from "effect";

import { SYSTEM_PATHS, type Principal } from "./identity";

/**
 * 장부의 포트 가운데 `os` 창구의 차례 장부(2026-11-06). 실물 차례 하나가 시스템 도구의 창구를 열면 그 차례를 여기에 적고, 창구는 어느 인스턴스가
 * 요청을 받아도 이 장부로 판정한다. `Store` 가 이 포트를 함께 든다.
 *
 * 차례를 연 인스턴스와 창구의 요청을 받는 인스턴스가 다를 수 있어서(Workflow SDK 의 단계,
 * `docs/decisions/2026-11-06-에이전트의-차례는-Workflow-SDK-의-단계로-나눠-돌리고-durable-harness-는-쓰지-않는다.md`) 프로세스의 메모리에 두지 않는다.
 *
 * ⚠ **차례는 커널의 세션 아래에 선다.** 그 조직의 세션이 아니면 적지 않고, 다른 조직 · 다른 세션의 번호로 찾으면 없는 것으로 답한다. 세션을 지우면 함께 지워진다.
 * ⚠ **만료가 지난 차례는 없는 것이다.** 차례가 끝나 지우지 못했을 때(함수가 죽었을 때) 창구가 그 차례를 받는 시간을 줄인다.
 * ⚠ **훅으로 알린 호출(`expectSystemCall`)은 한 번만 꺼낸다(`takeSystemCall`).** 사람에게 묻는 동안(`held`)은 꺼내지 않고, 견줄 열쇠가 다르면 꺼내지 않는다.
 *    두 요청이 같은 호출을 함께 꺼내도 하나만 `true` 다.
 * ⚠ **사람의 허락(`approveSystemCall`)도 하나가 호출 하나에만 쓰인다(`takeSystemApproval`).** 같은 열쇠로 둘을 허락했으면 둘을 꺼낼 수 있다.
 */
export interface SystemTurnRecord
{
    readonly turnId: string;
    readonly sessionId: string;
    /** 그 세션을 연 배포. 처리기는 이 배포의 자격으로 부른다 */
    readonly instanceId: string;
    /** 그 차례에 준 도구의 이름(`drive.write` 꼴) */
    readonly tools: ReadonlyArray<string>;
    /** 차례를 시작한 이. 창구가 처리기를 부를 설정을 이것으로 다시 짓는다 */
    readonly principal: Principal;
    readonly expiresAt: string;
}

export interface SystemTurnStore
{
    /** 차례 하나를 적는다. 그 조직의 세션이 아니면 적지 않고 `false` 다 */
    openSystemTurn(tenantId: string, turn: SystemTurnRecord): Promise<boolean>;
    /** 그 세션의 도는 차례. 없거나 만료가 지났거나 다른 세션 · 조직의 차례면 `undefined` 다 */
    getSystemTurn(tenantId: string, sessionId: string, turnId: string, now: Date): Promise<SystemTurnRecord | undefined>;
    /** 차례를 지운다. 그 차례의 호출과 허락도 함께 지운다 */
    closeSystemTurn(tenantId: string, turnId: string): Promise<void>;
    /** 훅으로 알린 호출을 적는다. `held` 면 처음부터 붙든 채로 적는다. 같은 번호를 다시 적으면 열쇠와 붙들었는지를 바꾼다 */
    expectSystemCall(tenantId: string, turnId: string, toolUseId: string, key: string | undefined, held: boolean): Promise<void>;
    /** 사람에게 묻는 동안 그 호출을 붙들거나(`true`) 푼다(`false`). 적은 적 없는 호출이면 아무것도 하지 않는다 */
    holdSystemCall(tenantId: string, turnId: string, toolUseId: string, held: boolean): Promise<void>;
    /** 거절되거나 끝난 호출을 지운다 */
    settleSystemCall(tenantId: string, turnId: string, toolUseId: string): Promise<void>;
    /**
     * 창구에 온 호출이 적어 둔 호출이면 지우고 `true` 다. 붙든 호출이면 `false` 이고, `key` 가 있으면 적어 둔 열쇠와 같아야 한다. `key` 가 없으면(입력이 도구의
     * 모양에 맞지 않으면) 열쇠를 견주지 않는다. 처리기가 그 입력을 거절하기 때문이다.
     */
    takeSystemCall(tenantId: string, turnId: string, toolUseId: string, key: string | undefined): Promise<boolean>;
    /** 사람이 허락한 호출 하나를 그 열쇠로 적는다 */
    approveSystemCall(tenantId: string, turnId: string, key: string): Promise<void>;
    /** 그 열쇠의 허락이 있으면 하나를 지우고 `true` 다 */
    takeSystemApproval(tenantId: string, turnId: string, key: string): Promise<boolean>;
}

const PrincipalSchema = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("person"), userId: Schema.String, role: Schema.Literals(["owner", "member"]), name: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("system"), via: Schema.Literals(SYSTEM_PATHS) }),
]);

const decodePrincipal = Schema.decodeUnknownOption(PrincipalSchema);

/** 장부에 적힌 차례의 주인을 다시 읽는다. 모양이 맞지 않으면 `undefined` 다. Postgres 장부가 `jsonb` 칸을 읽을 때 쓴다 */
export const principalOf = (value: unknown): Principal | undefined =>
{
    const decoded = decodePrincipal(value);

    return decoded._tag === "Some" ? decoded.value : undefined;
};
