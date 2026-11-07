/**
 * 장부의 포트 가운데 대리 창구의 차례 장부(2026-11-07). 실물 차례 하나가 대리 창구(`turn-proxy.ts`, 실행 구조 C-5)를 열면 그 차례를 여기에 적고, 창구는
 * 어느 인스턴스가 요청을 받아도 이 장부로 위 서버(모델 · 앱 서버)와 그 비밀을 찾는다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ **비밀은 봉인한 글(`sealed`)로만 적는다.** 커널이 금고의 열쇠로 봉인하고(그 차례에 묶인 문맥) 장부는 글을 그대로 들고만 있다. 장부를 읽을 수 있어도
 *    금고의 열쇠 없이는 모델 · 앱 서버의 열쇠를 꺼내지 못한다.
 * ⚠ **차례는 커널의 세션 아래에 선다.** 그 조직의 세션이 아니면 적지 않고, 다른 조직 · 다른 세션의 번호로 찾으면 없는 것으로 답한다. 세션을 지우면 함께 지워진다.
 * ⚠ **만료가 지난 차례는 없는 것이다.** 차례가 끝나 지우지 못했을 때(함수가 죽었을 때) 창구가 그 차례를 받는 시간을 줄인다.
 */
export interface ProxyTurnRecord
{
    readonly turnId: string;
    readonly sessionId: string;
    /** 위 서버와 그 비밀을 봉인한 글. 모양은 커널이 정한다 */
    readonly sealed: string;
    readonly expiresAt: string;
}

export interface ProxyTurnStore
{
    /** 차례 하나를 적는다. 그 조직의 세션이 아니면 적지 않고 `false` 다 */
    openProxyTurn(tenantId: string, turn: ProxyTurnRecord): Promise<boolean>;
    /** 그 세션의 도는 차례. 없거나 만료가 지났거나 다른 세션 · 조직의 차례면 `undefined` 다 */
    getProxyTurn(tenantId: string, sessionId: string, turnId: string, now: Date): Promise<ProxyTurnRecord | undefined>;
    /** 차례를 지운다 */
    closeProxyTurn(tenantId: string, turnId: string): Promise<void>;
}
