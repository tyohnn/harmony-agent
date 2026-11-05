import type { Connector, ConnectorOwner, ConnectorScan, NewConnector, NewPublisher, Publisher } from "@os-playground/apps";

/**
 * 장부의 포트 가운데 앱 스토어(7c)의 전역 표. 커넥터 · 개발자 프로필 · 스캔은 조직의 경계를 지나서 `tenantId` 를 받지 않는다
 * (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 누가 고칠 수 있는지는 커널이 판정한다(`ownsConnector`). 장부는 받은 줄을 그대로 적는다.
 * ⚠ 주소는 정준 주소(`connectorKey`)로 하나다. 다른 커넥터가 같은 주소나 슬러그를 들고 있으면 적지 않고 까닭을 돌려준다.
 */
export type ConnectorSave =
    | { readonly ok: true; readonly connector: Connector }
    | { readonly ok: false; readonly reason: "url-taken" | "slug-taken" | "invalid-url" };

export type PublisherSave = { readonly ok: true; readonly publisher: Publisher } | { readonly ok: false; readonly reason: "user-taken" };

export interface MarketplaceStore
{
    /**
     * 개발자 프로필을 적는다. 번호마다 한 줄이고, 다시 적으면 만든 때와 확인 상태는 두고 나머지를 바꾼다. 사람 하나에 프로필 하나라 다른 번호로
     * 같은 사람의 프로필을 적으면 적지 않고 `user-taken` 이다
     */
    savePublisher(publisher: NewPublisher): Promise<PublisherSave>;
    getPublisher(id: string): Promise<Publisher | undefined>;
    publisherOfUser(userId: string): Promise<Publisher | undefined>;

    /** 커넥터를 적는다. 번호마다 한 줄이고, 다시 적으면 만든 때는 두고 받은 칸으로 바꾼다 */
    saveConnector(connector: NewConnector): Promise<ConnectorSave>;
    getConnector(id: string): Promise<Connector | undefined>;
    connectorBySlug(slug: string): Promise<Connector | undefined>;
    /** 정준 주소가 같은 커넥터. 끝의 슬래시와 호스트의 대소문자는 견주지 않는다 */
    connectorByUrl(url: string): Promise<Connector | undefined>;
    /** 커넥터들. 주인으로 좁히고 슬러그의 바이트 차례다 */
    listConnectors(filter?: { readonly owner?: ConnectorOwner }): Promise<ReadonlyArray<Connector>>;
    /** 커넥터를 지운다. 그 스캔도 함께 지운다 */
    deleteConnector(id: string): Promise<boolean>;

    /** 스캔 한 번을 덧붙인다. 없는 커넥터면 `undefined` 다 */
    addConnectorScan(scan: ConnectorScan): Promise<ConnectorScan | undefined>;
    /** 마지막 스캔. 같은 때면 나중에 덧붙인 것이다 */
    latestConnectorScan(connectorId: string): Promise<ConnectorScan | undefined>;
}
