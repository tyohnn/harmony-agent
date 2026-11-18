import type { AppCall, AppCredential, AppGrant, AppInstallation, AppSubscription, AppWake, AppWakeStatus, AuditedApi, CredentialHolder, NewAppCall, NewAppCredential, NewAppGrant, NewAppInstallation, NewAppSubscription, NewAppWake } from "@os-playground/apps";

/**
 * Store 포트 가운데 설치한 앱 쪽의 줄: 구독(8b) · 동의와 한 일(9단계) · 재실행 · 자격 증명 금고(7b-2) · 설치. `Store` 가 이 포트를 함께 든다.
 */
export interface AppLedgerStore
{
    /**
     * 앱이 배포를 실행하는 구독을 세운다(8b). 같은 앱 · 같은 배포의 구독이 있으면 번호와 만든 때는 두고 이벤트 이름 · 비밀 · 상태를
     * 바꾼다. 그 테넌트에 없는 배포면 `undefined` 다
     */
    saveAppSubscription(tenantId: string, subscription: NewAppSubscription): Promise<AppSubscription | undefined>;
    getAppSubscription(tenantId: string, id: string): Promise<AppSubscription | undefined>;
    /** 구독의 목록. 앱이나 배포로 좁히고, 만든 차례다 */
    listAppSubscriptions(tenantId: string, filter?: { readonly appId?: string; readonly deploymentId?: string }): Promise<ReadonlyArray<AppSubscription>>;
    deleteAppSubscription(tenantId: string, id: string): Promise<boolean>;

    /**
     * 앱의 동의를 적는다(9단계). 동의는 (조직, 사람, 앱)마다 하나다(2026-11-18). 같은 기록이 있으면 처음 동의한 때는 두고 권한과 고친 때를 바꾼다.
     * 그 조직의 사람이 아니면 DB 가 받지 않는다
     */
    saveAppGrant(tenantId: string, grant: NewAppGrant): Promise<AppGrant>;
    getAppGrant(tenantId: string, userId: string, appId: string): Promise<AppGrant | undefined>;
    /** 그 사람의 동의. 앱 번호 차례다 */
    listAppGrants(tenantId: string, userId: string): Promise<ReadonlyArray<AppGrant>>;
    deleteAppGrant(tenantId: string, userId: string, appId: string): Promise<boolean>;

    /** 앱이 한 일을 한 줄 덧붙인다. 고치거나 삭제하는 연산은 없다 */
    recordAppCall(tenantId: string, call: NewAppCall): Promise<AppCall>;
    /** 앱이 한 일. 앱 · 세션 · API 로 좁히고, 최근 것이 앞이다. `limit` 을 주지 않으면 모두다 */
    listAppCalls(tenantId: string, filter?: { readonly appId?: string; readonly sessionId?: string; readonly api?: AuditedApi; readonly limit?: number }): Promise<ReadonlyArray<AppCall>>;

    /** 앱이 청한 재실행을 적는다. 그 테넌트에 없는 배포면 `undefined` 다 */
    scheduleAppWake(tenantId: string, wake: NewAppWake): Promise<AppWake | undefined>;
    /** 때가 온(`at <= now`) 기다리는 재실행. 이른 것이 앞이다 */
    dueAppWakes(tenantId: string, now: string): Promise<ReadonlyArray<AppWake>>;
    /** 기다리는 재실행을 끝낸다. 이미 끝났거나 없으면 `undefined` 다. 실행하는 쪽이 둘이어도 하나만 끝낸다 */
    settleAppWake(tenantId: string, id: string, settled: { readonly status: Exclude<AppWakeStatus, "pending">; readonly runId?: string; readonly now: string }): Promise<AppWake | undefined>;
    /** 배포나 앱으로 좁히고, 때의 턴이다 */
    listAppWakes(tenantId: string, filter?: { readonly deploymentId?: string; readonly appId?: string }): Promise<ReadonlyArray<AppWake>>;

    /**
     * 앱의 자격 증명 금고(7b-2). 테넌트 하나 · 앱 하나 · 주인(`holder`: `org` · `team:` · `project:` · `person:`) 하나에 한 줄이다. 다시 적으면
     * 만든 때는 두고 나머지 칸을 받은 대로 바꾸며, 받지 않은 칸은 비운다. 봉인한 글(`sealed` · `pending`)은 풀지 않고 받은 그대로 돌려준다.
     * 주인을 싣기 전에 적힌 줄은 조직 공개(`org`)로 읽는다
     */
    saveAppCredential(tenantId: string, credential: NewAppCredential): Promise<AppCredential>;
    getAppCredential(tenantId: string, appId: string, holder: CredentialHolder): Promise<AppCredential | undefined>;
    /** 그 테넌트의 자격 증명. 앱 번호, 그다음 주인의 바이트 차례다 */
    listAppCredentials(tenantId: string): Promise<ReadonlyArray<AppCredential>>;
    deleteAppCredential(tenantId: string, appId: string, holder: CredentialHolder): Promise<boolean>;
    /**
     * 자격 증명 한 줄을 잠그고 `work` 를 실행한다. 같은 테넌트 · 같은 앱 · 같은 주인의 잠금은 하나씩만 들어오고, 기다린 쪽은 앞선 쪽이 끝난 뒤에
     * 들어와 앞선 쪽이 적은 줄을 읽는다. 토큰 갱신이 서버 여럿에서 겹치지 않게 하는 자리다(실행하는 갱신 토큰을 두 번 내밀면 인가 서버가
     * 연결을 철회한다). 주인이 다르면 토큰도 달라서 서로 기다리지 않는다. `work` 가 던지면 잠금을 풀고 그대로 던진다. 메모리 · 파일 DB 는
     * 프로세스 안에서, Postgres 는 DB 에서 잠근다
     */
    lockAppCredential<T>(tenantId: string, appId: string, holder: CredentialHolder, work: () => Promise<T>): Promise<T>;

    /**
     * 사람이 추가한 앱(2026-11-18). (조직, 사람, 앱 번호)마다 한 줄이다. 다시 추가하면 처음 추가한 때는 두고 매니페스트와 고친 때를 바꾼다. 매니페스트는
     * 커널이 검사를 지난 것만 넘기고, DB 는 받은 그대로 돌려준다. 그 조직의 사람이 아니면 `undefined` 다
     */
    saveAppInstallation(tenantId: string, userId: string, installation: NewAppInstallation): Promise<AppInstallation | undefined>;
    getAppInstallation(tenantId: string, userId: string, appId: string): Promise<AppInstallation | undefined>;
    /** 그 사람이 추가한 앱. 처음 추가한 턴이고, 같은 때면 앱 번호 차례다 */
    listAppInstallations(tenantId: string, userId: string): Promise<ReadonlyArray<AppInstallation>>;
    /** 그 사람의 줄을 삭제한다. 없으면 `false` 다. 조직 앱의 등록 줄은 이 길로 지워지지 않는다(그 사람이 추가한 줄만 빠진다) */
    deleteAppInstallation(tenantId: string, userId: string, appId: string): Promise<boolean>;
    /** 그 조직에서 그 앱을 추가한 사람들의 줄. 처음 추가한 턴이다. 스토어의 버전 따라가기 · 도구 권한이 쓴다 */
    listAppInstallers(tenantId: string, appId: string): Promise<ReadonlyArray<AppInstallation>>;
}
