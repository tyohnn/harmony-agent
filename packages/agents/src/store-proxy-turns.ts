/**
 * Store 포트 가운데 대리 창구의 턴 DB(2026-11-07). 실물 턴 하나가 대리 창구(`turn-proxy.ts`, 실행 구조 C-5)를 열면 그 턴을 여기에 적고, 창구는
 * 어느 인스턴스가 요청을 받아도 이 DB 로 위 서버(모델 · 앱 서버)와 그 비밀을 찾는다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ **비밀은 봉인한 텍스트(`sealed`)로만 적는다.** 커널이 금고의 키로 봉인하고(그 턴에 묶인 문맥) DB 는 텍스트를 그대로 들고만 있다. DB 를 읽을 수 있어도
 *    금고의 키 없이는 모델 · 앱 서버의 키를 꺼내지 못한다.
 * ⚠ **턴은 커널의 세션 아래에 선다.** 그 조직의 세션이 아니면 적지 않고, 다른 조직 · 다른 세션의 번호로 찾으면 없는 것으로 답한다. 세션을 삭제하면 함께 삭제된다.
 * ⚠ **만료가 지난 턴은 없는 것이다.** 턴이 끝나 삭제하지 못했을 때(함수가 죽었을 때) 창구가 그 턴을 받는 시간을 줄인다.
 */
export interface ProxyTurnRecord
{
    readonly turnId: string;
    readonly sessionId: string;
    /** 위 서버와 그 비밀을 봉인한 텍스트. 모양은 커널이 정한다 */
    readonly sealed: string;
    readonly expiresAt: string;
}

export interface ProxyTurnStore
{
    /** 턴 하나를 적는다. 그 조직의 세션이 아니면 적지 않고 `false` 다 */
    openProxyTurn(tenantId: string, turn: ProxyTurnRecord): Promise<boolean>;
    /** 그 세션의 실행되는 턴. 없거나 만료가 지났거나 다른 세션 · 조직의 턴이면 `undefined` 다 */
    getProxyTurn(tenantId: string, sessionId: string, turnId: string, now: Date): Promise<ProxyTurnRecord | undefined>;
    /** 턴을 삭제한다 */
    closeProxyTurn(tenantId: string, turnId: string): Promise<void>;
}
