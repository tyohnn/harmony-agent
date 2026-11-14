import type { ConnectorConnection, NewConnectorConnection } from "@os-playground/apps";

/**
 * Store 포트 가운데 개발자가 콘솔에서 맺은 커넥터의 OAuth 연결(B2). 커넥터 · 프로필처럼 전역 표라 `tenantId` 를 받지 않는다. `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 누가 맺을 수 있는지는 커널이 판정한다(`ownsConnector`). DB 는 받은 줄을 그대로 적는다.
 * ⚠ 커넥터를 삭제하면 그 연결도 함께 삭제한다.
 */
export interface ConnectorConnectionStore
{
    /** 연결을 적는다. 커넥터 하나 · 프로필 하나에 한 줄이고, 다시 적으면 만든 때는 두고 받은 칸으로 바꾼다. 없는 커넥터면 `undefined` 다 */
    saveConnectorConnection(connection: NewConnectorConnection): Promise<ConnectorConnection | undefined>;
    getConnectorConnection(connectorId: string, publisherId: string): Promise<ConnectorConnection | undefined>;
    deleteConnectorConnection(connectorId: string, publisherId: string): Promise<boolean>;
    /** 그 연결을 잠그고 일을 한다(토큰 갱신이 서버 여럿에서 겹치지 않게). 줄이 아직 없어도 잠근다 */
    lockConnectorConnection<T>(connectorId: string, publisherId: string, work: () => Promise<T>): Promise<T>;
}
