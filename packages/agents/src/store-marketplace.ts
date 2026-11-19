import type {
    AppBundle,
    AppListing,
    AppSubmission,
    AppVersion,
    Connector,
    ConnectorOwner,
    ConnectorScan,
    EvalCase,
    EvalRun,
    NewAppBundle,
    NewAppListing,
    NewAppSubmission,
    NewAppVersion,
    NewReviewDraft,
    NewConnector,
    NewEvalCase,
    NewPublisher,
    Publisher,
    ReviewEvent,
    ReviewDraft,
    SubmissionStatus,
} from "@os-playground/apps";

/**
 * Store 포트 가운데 앱 스토어(7c)의 전역 표. 커넥터 · 개발자 프로필 · 스캔은 조직의 경계를 지나서 `tenantId` 를 받지 않는다
 * (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 누가 고칠 수 있는지는 커널이 판정한다(`ownsConnector`). DB 는 받은 줄을 그대로 적는다.
 * ⚠ 주소는 정준 주소(`connectorKey`)로 하나다. 다른 커넥터가 같은 주소나 슬러그를 들고 있으면 적지 않고 이유를 돌려준다.
 */
export type ConnectorSave =
    | { readonly ok: true; readonly connector: Connector }
    | { readonly ok: false; readonly reason: "url-taken" | "slug-taken" | "invalid-url" };

export type PublisherSave = { readonly ok: true; readonly publisher: Publisher } | { readonly ok: false; readonly reason: "user-taken" };

export type BundleSave = { readonly ok: true; readonly bundle: AppBundle } | { readonly ok: false; readonly reason: "app-id-taken" };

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
    /** 커넥터를 삭제한다. 그 스캔도 함께 삭제한다 */
    deleteConnector(id: string): Promise<boolean>;

    /** 스캔 한 번을 덧붙인다. 없는 커넥터면 `undefined` 다 */
    addConnectorScan(scan: ConnectorScan): Promise<ConnectorScan | undefined>;
    /** 마지막 스캔. 같은 때면 나중에 덧붙인 것이다 */
    latestConnectorScan(connectorId: string): Promise<ConnectorScan | undefined>;

    /** 앱 패키지를 적는다(7c-2). 앱 번호 하나에 하나이고, 다른 묶음이 그 번호를 들고 있으면 적지 않는다. 다시 적으면 그대로 둔다 */
    saveBundle(bundle: NewAppBundle): Promise<BundleSave>;
    getBundle(id: string): Promise<AppBundle | undefined>;
    bundleByAppId(appId: string): Promise<AppBundle | undefined>;
    /** 프로필의 묶음. 앱 번호의 바이트 차례다 */
    listBundles(publisherId: string): Promise<ReadonlyArray<AppBundle>>;

    /** 버전을 덧붙인다. 같은 묶음에 같은 해시의 버전이 있으면 적지 않고 그 버전을 돌려준다(`created: false`). 없는 묶음이면 `undefined` 다 */
    addVersion(version: NewAppVersion): Promise<{ readonly version: AppVersion; readonly created: boolean } | undefined>;
    getVersion(id: string): Promise<AppVersion | undefined>;
    /** 패키지의 버전들. 최근 것이 앞이다 */
    listVersions(bundleId: string): Promise<ReadonlyArray<AppVersion>>;
    /** 버전을 삭제한다. 그 버전의 리뷰 초안도 함께 삭제한다. 제출이나 스토어의 목록이 가리키는 버전은 삭제하지 않고 `false` 다(심사 기록과 스토어가 그 버전을 가리킨다) */
    deleteVersion(id: string): Promise<boolean>;
    /** 버전의 리뷰 초안(버전 하나에 하나) */
    getReviewDraft(versionId: string): Promise<ReviewDraft | undefined>;
    /** 리뷰 초안을 적는다. 다시 적으면 받은 칸으로 바꾼다. 없는 버전이면 `undefined` 다 */
    saveReviewDraft(draft: NewReviewDraft): Promise<ReviewDraft | undefined>;
    /**
     * 버전을 써 보기로 추가한 (조직, 사람)과 그 앱 번호(2026-11-18 부터 사람마다다). ⚠ 조직을 가리지 않는 읽기다. 개발자가 최신 버전을 삭제할 때 그 버전의 써 보기 설치를 걷는 길만 쓴다
     */
    listVersionInstallations(versionId: string): Promise<ReadonlyArray<{ readonly tenantId: string; readonly userId: string; readonly appId: string }>>;

    /** 제출을 적는다(7c-3). 번호마다 한 줄이고 버전 하나에 하나다. 다시 적으면 만든 때는 두고 받은 칸으로 바꾼다 */
    saveSubmission(submission: NewAppSubmission): Promise<AppSubmission>;
    getSubmission(id: string): Promise<AppSubmission | undefined>;
    submissionOfVersion(versionId: string): Promise<AppSubmission | undefined>;
    /** 제출들. 묶음 · 상태로 좁히고 최근 것이 앞이다 */
    listSubmissions(filter?: { readonly bundleId?: string; readonly statuses?: ReadonlyArray<SubmissionStatus> }): Promise<ReadonlyArray<AppSubmission>>;
    /** 심사의 이벤트를 덧붙인다. 고치거나 삭제하는 연산은 없다 */
    addReviewEvent(event: ReviewEvent): Promise<ReviewEvent>;
    /** 제출 하나의 이벤트. 덧붙인 턴이다 */
    listReviewEvents(submissionId: string): Promise<ReadonlyArray<ReviewEvent>>;

    /** 스토어의 목록을 적는다(7c-4). 묶음 하나에 하나이고, 다시 적으면 처음 게시한 때는 두고 버전과 고친 때를 바꾼다 */
    saveListing(listing: NewAppListing): Promise<AppListing>;
    getListing(id: string): Promise<AppListing | undefined>;
    listingBySlug(slug: string): Promise<AppListing | undefined>;
    listingOfBundle(bundleId: string): Promise<AppListing | undefined>;
    /** 게시된 목록. 처음 게시한 턴이다 */
    listListings(): Promise<ReadonlyArray<AppListing>>;
    /** 그 목록으로 앱을 추가한 줄의 수. 2026-11-18 부터 (조직, 사람)마다 한 줄이라 사람의 수다 */
    countListingInstalls(listingId: string): Promise<number>;

    /**
     * 평가 케이스를 적는다(7d-4). 묶음의 것이고 번호마다 한 줄이다. 다시 적으면 만든 때는 둔다.
     */
    saveEvalCase(evalCase: NewEvalCase): Promise<EvalCase>;
    /** 묶음의 평가 케이스. 만든 차례다 */
    listEvalCases(bundleId: string): Promise<ReadonlyArray<EvalCase>>;
    /** 묶음의 케이스 하나를 삭제한다. 다른 묶음의 번호면 삭제하지 않는다 */
    deleteEvalCase(bundleId: string, id: string): Promise<boolean>;
    /** 평가 실행을 적는다. 번호마다 한 줄이고 다시 적으면 바꾼다(실행되는 중 → 끝남) */
    saveEvalRun(run: EvalRun): Promise<EvalRun>;
    getEvalRun(id: string): Promise<EvalRun | undefined>;
    /** 묶음의 평가 실행. 최근에 시작한 것이 앞이다 */
    listEvalRuns(bundleId: string): Promise<ReadonlyArray<EvalRun>>;
}
