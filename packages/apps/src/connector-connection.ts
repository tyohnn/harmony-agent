import type { ReconnectReason } from "./credential";

/**
 * 개발자가 콘솔에서 제 커넥터의 MCP 서버에 맺은 OAuth 연결(B2, ChatGPT 의 「Reconnect」). 커넥터 하나 · 개발자 프로필 하나에 한 줄이다.
 *
 * 조직의 앱 금고(`AppCredential`)와 따로 둔다. 커넥터와 프로필은 조직의 경계를 지나는 전역의 것이고, 하루 한 번의 다시 스캔은 사람 없이 실행되기
 * 때문이다. 쓰임은 스캔 하나뿐이다: 콘솔의 「다시 스캔」 · 제출 전 검사 · 하루 한 번의 다시 스캔이 지켜지는 서버의 도구를 이 토큰으로 읽는다.
 *
 * ⚠ 토큰 · 흐름은 봉인한 텍스트로만 둔다(`sealed` · `pending`). DB 는 그 텍스트를 풀지 않는다.
 */
export interface ConnectorConnection
{
    readonly connectorId: string;
    readonly publisherId: string;
    /** `pending` 은 아직 한 번도 맺지 않고 흐름만 시작한 상태다 */
    readonly status: "pending" | "connected" | "needs-reconnect";
    readonly reason?: ReconnectReason;
    /** 토큰을 준 인가 서버. 클라이언트 번호는 이 인가 서버에만 쓴다 */
    readonly issuer?: string;
    readonly clientId?: string;
    /** 토큰을 쓸 자원(PRM 의 `resource`). 커넥터 주소가 이 자원 밖으로 바뀌면 토큰을 보내지 않는다 */
    readonly resource?: string;
    readonly scope?: string;
    readonly expiresAt?: string;
    /** 봉인한 토큰 그룹(`TokenSecrets` 와 같은 모양) */
    readonly sealed?: string;
    /** 봉인한, 진행 중인 인가 흐름 */
    readonly pending?: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}

/** 연결을 적을 때 받는 칸. 없는 칸은 비운다(덮어쓴다). 만든 때는 처음 적은 때를 둔다 */
export type NewConnectorConnection = Omit<ConnectorConnection, "createdAt" | "updatedAt"> & { readonly now: string };
