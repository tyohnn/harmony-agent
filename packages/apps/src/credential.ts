import { canonicalResource, resourceCovers } from "./oauth-discovery";
import { coversScope, scopeShortfall, scopeUnion } from "./oauth-flow";

/**
 * 앱의 자격 증명 금고(7b-2). 테넌트 하나 · 앱 하나 · 주인(`holder`) 하나에 한 줄이고, Store 포트(`@os-playground/agents` 의 `Store`)가 이 모양을 둔다.
 *
 * ⚠ **자격 증명은 대화가 열린 자리(청중)의 것이다.** 주인은 기억의 범위와 같은 키(`org` · `team:<번호>` · `project:<번호>` · `person:<사람 번호>`)이고,
 *    DM 의 턴은 그 사람의 줄을, 비공개 채널의 턴은 그 채널의 줄을, 공개 채널과 사람 없는 턴은 조직 공개 줄을 싣는다
 *    (`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
 *
 * ⚠ **토큰과 비밀은 봉인한 글(`sealed` · `pending`)로만 둔다.** DB 는 그 글을 풀지 않고 받은 그대로 돌려준다. 봉인과 풀기는 커널이
 *    `KERNEL_VAULT_KEY` 로 한다(`packages/kernel/src/vault.ts`). 화면 · 모델 · 앱의 화면에는 봉인한 글도 토큰도 나가지 않는다.
 * ⚠ 봉인하지 않은 칸(상태 · issuer · 클라이언트 번호 · 자원 · 범위 · 끝나는 때)은 비밀이 아니다. 화면이 연결 상태를 그리고, 커널이 토큰을
 *    어느 서버에 보내도 되는지 선택하는 데 쓴다.
 */
export type CredentialStatus = "pending" | "connected" | "needs-reconnect";

/** 다시 연결해야 하는 이유 */
export type ReconnectReason = "expired" | "revoked" | "server-changed" | "unreadable";

/**
 * 화면이 보는 「다시 연결」의 이유. 금고에 적는 이유(`ReconnectReason`, DB 의 `app_credential_reason_check`)에 `key-retired` 를 더한다.
 * `key-retired` 는 옛 API 키로 맺은 줄을 읽을 때만 짓고 DB 에 적지 않는다(2026-11-18).
 */
export type ConnectionReason = ReconnectReason | "key-retired";

/** 자격 증명의 주인: `org` · `team:<팀 번호>` · `project:<프로젝트 번호>` · `person:<사람 번호>` · `agent:<배포 번호>` */
export type CredentialHolder = string;

/** 조직 공개 자격. 범위 없이 적힌 지난 줄(7b-2)도 이 주인이다 */
export const ORG_HOLDER: CredentialHolder = "org";

const HOLDER = /^(org|(team|project|person|agent):[^\s:/]+)$/;

export const validHolder = (holder: string): boolean => HOLDER.test(holder);

export const personHolder = (userId: string): CredentialHolder => `person:${userId}`;

/** 주인이 사람이면 그 사람의 번호 */
export const holderPerson = (holder: CredentialHolder): string | undefined => (holder.startsWith("person:") ? holder.slice("person:".length) : undefined);

/** 배포의 에이전트 계정(2026-11-06). 소유자가 앱에 등록한 그 배포의 클라이언트가 이 줄에 선다 */
export const agentHolder = (deploymentId: string): CredentialHolder => `agent:${deploymentId}`;

/** 주인이 배포의 에이전트 계정이면 그 배포의 번호 */
export const holderAgent = (holder: CredentialHolder): string | undefined => (holder.startsWith("agent:") ? holder.slice("agent:".length) : undefined);

/**
 * 부름이 실을 줄의 차례. 주인의 줄이 먼저이고 없으면 조직 공개 줄이다. 조직 공개 줄에는 조직의 누구나 볼 수 있는 것만 담기므로, DM 이든 비공개
 * 채널이든 그 청중이 볼 수 있는 범위 안이다(12b 에서 DM 과 비공개 채널이 조직 공개 기억을 함께 펼치는 것과 같은 이유).
 *
 * ⚠ 거꾸로는 없다. 조직 공개 청중에게 사람이나 채널의 줄을 싣지 않는다.
 */
export const holderChain = (holder: CredentialHolder): ReadonlyArray<CredentialHolder> => (holder === ORG_HOLDER ? [ORG_HOLDER] : [holder, ORG_HOLDER]);

/**
 * 배포가 호출할 때 볼 줄의 차례(2026-11-06). 배포가 채널 · 조직의 자리에서 호출하면 그 배포의 에이전트 계정이 먼저이고, 없으면 청중의 줄 → 조직 공개다.
 *
 * ⚠ **DM(사람의 줄)에서는 에이전트 계정을 보지 않는다.** DM 은 그 사람의 자리라 그 사람이 맺은 연결로 호출한다. 에이전트 계정은 앱의 소유자가 그 배포에게
 *    준 권한이라, 조직의 누구나 여는 DM 에서 그 권한을 빌려 쓰게 두지 않는다.
 */
export const callChain = (holder: CredentialHolder, deploymentId?: string): ReadonlyArray<CredentialHolder> =>
    deploymentId === undefined || holderPerson(holder) !== undefined ? holderChain(holder) : [agentHolder(deploymentId), ...holderChain(holder)];

/**
 * 범위가 모자라 막힌 도구 하나. 도구가 `securitySchemes` 에 범위를 적지 않아, 실제로 403 `insufficient_scope` 를 받고서야 안 도구다.
 * `scope` 는 그 도전이 청한 범위 가운데 받지 못한 것이고, 도전이 범위를 싣지 않았으면 없다.
 */
export interface BlockedTool
{
    readonly tool: string;
    readonly scope?: string;
}

export interface AppCredential
{
    readonly tenantId: string;
    readonly appId: string;
    /**
     * 자격 증명의 종류(7c-1). 없으면 `oauth` 다. `agent` 는 배포의 에이전트 계정(2026-11-06)이고, 봉인한 글은 등록의 관리 토큰과 마지막으로 받은 접근 토큰이다.
     * `token` 은 2026-11-18 전에 사람이 붙여 넣은 API 키를 봉인한 줄이다. 이제 새로 적지 않고, 남은 줄은 「다시 연결」로 읽으며 모델 호출에 싣지 않는다(`retiredKey`)
     */
    readonly kind?: "oauth" | "token" | "agent";
    /** 자격 증명의 주인. 주인을 싣기 전(7b-2)에 적힌 줄은 조직 공개(`org`)다 */
    readonly holder: CredentialHolder;
    /** `pending` 은 아직 한 번도 연결하지 않고 흐름만 시작한 상태다 */
    readonly status: CredentialStatus;
    readonly reason?: ReconnectReason;
    /** 토큰을 준 인가 서버. 클라이언트 번호는 이 인가 서버에만 쓴다(명세 「Authorization Server Binding」) */
    readonly issuer?: string;
    readonly clientId?: string;
    /** 토큰을 쓸 자원(PRM 의 `resource`). 앱 서버의 주소가 이 자원 밖으로 바뀌면 토큰을 보내지 않는다 */
    readonly resource?: string;
    /** 받은 범위 */
    readonly scope?: string;
    /**
     * 모자란 범위: 서버가 청한 범위 가운데 받은 범위에 없는 것. 범위가 모자라다는 답을 받아도 연결은 「연결됨」 그대로이고, 사람이 「권한 더 받기」로
     * 받은 범위와 이 범위를 합쳐 다시 인가한다
     */
    readonly missingScope?: string;
    /** 범위를 적지 않았는데 403 을 받아 막힌 도구. 이 도구만 막고 같은 연결의 다른 도구는 그대로 호출한다 */
    readonly blockedTools?: ReadonlyArray<BlockedTool>;
    readonly expiresAt?: string;
    /**
     * 인가 서버가 아는 이 연결의 사용자(OIDC 의 ID 토큰 `sub`). 사람의 줄이면 채널의 증서가 구성원 목록을 이 값으로 싣는다. 이메일을 맞추지 않는다
     */
    readonly subject?: string;
    /** 봉인한 토큰 묶음(접근 · 갱신 토큰, 클라이언트 비밀, 토큰 끝점) */
    readonly sealed?: string;
    /** 봉인한, 진행 중인 인가 흐름(state · PKCE 의 code_verifier · 적어 둔 issuer · 돌아갈 곳) */
    readonly pending?: string;
    readonly createdAt: string;
    readonly updatedAt: string;
}

/** 자격 증명을 적을 때 받는 칸. 없는 칸은 비운다(덮어쓴다). 만든 때는 처음 적은 때를 둔다 */
export type NewAppCredential = Omit<AppCredential, "tenantId" | "createdAt" | "updatedAt"> & { readonly now: string };

/** 화면에 보이는 연결 상태. 봉인한 글은 싣지 않는다 */
export type ConnectionState = "not-connected" | "connected" | "needs-reconnect";

export interface ConnectionView
{
    readonly state: ConnectionState;
    readonly reason?: ConnectionReason;
    readonly scope?: string;
    readonly expiresAt?: string;
    /** 연결됨이지만 모자란 범위. 있으면 화면이 「권한 더 받기」를 세운다 */
    readonly missingScope?: string;
    /** 연결됨이지만 범위가 모자라 막힌 도구의 이름 */
    readonly blockedTools?: ReadonlyArray<string>;
}

/** 2026-11-18 전에 붙여 넣은 API 키로 맺은 줄인가. 그 줄은 「다시 연결」로 읽고 키를 모델 호출에 싣지 않는다 */
export const retiredKey = (credential: Pick<AppCredential, "kind">): boolean => credential.kind === "token";

/** 모자람의 칸. 연결 상태는 바꾸지 않는다 */
const shortfallOf = (credential: Pick<AppCredential, "missingScope" | "blockedTools">): Pick<ConnectionView, "missingScope" | "blockedTools"> => ({
    ...(credential.missingScope === undefined ? {} : { missingScope: credential.missingScope }),
    ...(credential.blockedTools === undefined || credential.blockedTools.length === 0 ? {} : { blockedTools: credential.blockedTools.map((blocked) => blocked.tool) }),
});

/**
 * 화면에 보일 연결 상태. 토큰이 없으면 연결하지 않은 것이고, 앱 서버의 주소가 토큰의 자원 밖으로 바뀌었으면 다시 연결해야 한다.
 *
 * ⚠ 범위가 모자라도 연결됨이다. 모자란 범위와 막힌 도구를 실어 화면이 「권한 더 받기」를 세운다(2026-11-06 에 다시 정함). 토큰이 무효이거나
 *    갱신이 거절되었을 때만 「다시 연결」이다.
 */
export const connectionView = (credential: AppCredential | undefined, serverUrl: string): ConnectionView =>
{
    if (credential === undefined || credential.sealed === undefined || credential.status === "pending")
    {
        return { state: "not-connected" };
    }

    // ⚠ 옛 API 키의 줄은 주소 · 상태와 상관없이 「다시 연결」이다. 키로는 다시 잇지 못하니 사람이 로그인으로 잇는다
    if (retiredKey(credential))
    {
        return { state: "needs-reconnect", reason: "key-retired" };
    }

    const scope = credential.scope === undefined ? {} : { scope: credential.scope };

    if (credential.resource === undefined || !resourceCovers(credential.resource, serverUrl))
    {
        return { state: "needs-reconnect", reason: "server-changed", ...scope };
    }

    if (credential.status === "needs-reconnect")
    {
        return { state: "needs-reconnect", ...(credential.reason === undefined ? {} : { reason: credential.reason }), ...scope };
    }

    if (credential.kind === "agent")
    {
        return { state: "connected", ...(credential.scope === undefined ? {} : { scope: credential.scope }) };
    }

    return { state: "connected", ...scope, ...(credential.expiresAt === undefined ? {} : { expiresAt: credential.expiresAt }), ...shortfallOf(credential) };
};

/** 모자람의 기록. 둘 다 비면 모자란 것이 없다 */
export interface Shortfall
{
    readonly missingScope?: string;
    readonly blockedTools?: ReadonlyArray<BlockedTool>;
}

const shortfall = (missingScope: string | undefined, blockedTools: ReadonlyArray<BlockedTool>): Shortfall => ({
    ...(missingScope === undefined ? {} : { missingScope }),
    ...(blockedTools.length === 0 ? {} : { blockedTools }),
});

/**
 * 범위가 모자라다는 답(403 `insufficient_scope`, 도구 결과의 같은 도전)을 받은 뒤의 모자람. 도전의 범위 가운데 받지 못한 것을 모자란 범위에
 * 더하고, 도구 이름을 주면 그 도구를 막는다(같은 도구는 한 줄로 바꿔 적는다).
 *
 * ⚠ **연결 상태는 바꾸지 않는다.** 도구 하나가 범위가 모자라도 같은 연결의 다른 도구는 그대로 호출한다(2026-11-06 에 다시 정함).
 * ⚠ 도구 이름은 그 도구가 `securitySchemes` 에 범위를 적지 않았을 때만 넘긴다. 적은 도구는 받은 범위로 셈해 막는다(`toolAccess`).
 */
export const noteShortfall = (credential: Pick<AppCredential, "scope" | "missingScope" | "blockedTools">, challenge: { readonly scope?: string; readonly tool?: string }): Shortfall =>
{
    const lacking = scopeShortfall(credential.scope, challenge.scope);
    const others = (credential.blockedTools ?? []).filter((blocked) => blocked.tool !== challenge.tool);
    const blocked = challenge.tool === undefined ? others : [...others, { tool: challenge.tool, ...(lacking === undefined ? {} : { scope: lacking }) }];

    return shortfall(scopeUnion(credential.missingScope, lacking), blocked);
};

/**
 * 새 토큰을 받은 뒤 남는 모자람. 받은 범위가 담은 모자란 범위는 삭제한다. 사람이 다시 인가했으면(`regranted`) 막힌 도구를 모두 풀어 다시 호출해 보게 하고,
 * 갱신이면 받은 범위가 담은 도구만 푼다(범위를 모르는 도구는 갱신으로 풀리지 않는다).
 */
export const shortfallAfterGrant = (credential: Pick<AppCredential, "missingScope" | "blockedTools">, granted: string | undefined, regranted: boolean): Shortfall =>
    shortfall(
        scopeShortfall(granted, credential.missingScope),
        regranted ? [] : (credential.blockedTools ?? []).filter((blocked) => blocked.scope === undefined || !coversScope(granted, blocked.scope)),
    );

/** 「권한 더 받기」에서 청할 범위: 받은 범위와 모자란 범위(막힌 도구가 청한 범위를 포함한다) */
export const stepUpScope = (credential: Pick<AppCredential, "scope" | "missingScope"> | undefined): string | undefined =>
    credential === undefined ? undefined : scopeUnion(credential.scope, credential.missingScope);

/** 범위를 다시 정하기(2026-11-06) 전에 적힌 줄. 「다시 연결(scope)」과 그때 더 필요하다던 범위(받은 범위를 합친 것)를 실었다 */
export type LegacyScopeRow = Omit<AppCredential, "reason"> & { readonly reason?: ReconnectReason | "scope"; readonly requiredScope?: string };

/**
 * 지난 줄을 지금 모양으로 읽는다. 「다시 연결(scope)」은 연결됨으로, 더 필요하던 범위는 받은 범위와의 차이(모자란 범위)로 옮긴다. Postgres 는
 * 마이그레이션(20261106000900)이 같은 규칙으로 옮기고, 파일 DB 는 읽을 때 이 함수를 지난다.
 */
export const fromLegacyScope = (row: LegacyScopeRow): AppCredential =>
{
    const { reason, requiredScope, missingScope, ...rest } = row;
    const missing = scopeUnion(missingScope, scopeShortfall(rest.scope, requiredScope));
    const scoped = reason === "scope";

    return {
        ...rest,
        ...(scoped && rest.status === "needs-reconnect" ? { status: "connected" as const } : {}),
        ...(reason === undefined || reason === "scope" ? {} : { reason }),
        ...(missing === undefined ? {} : { missingScope: missing }),
    };
};

/**
 * 봉인한 글을 앱 · 주인 · 쓰임에 묶는 문맥. 다른 앱 · 다른 주인의 줄이나 다른 쓰임의 글로 바꿔 끼우면 풀리지 않는다. 그래서 DB 를 고칠 수 있는
 * 사람이 사람의 토큰을 채널의 줄로 옮겨 적어도 풀리지 않는다.
 *
 * ⚠ 조직 공개 줄의 문맥은 주인을 싣기 전(7b-2)의 글 그대로다. 지난 줄을 다시 봉인하지 않고 읽는다.
 */
export const sealContext = (tenantId: string, appId: string, purpose: "tokens" | "pending", holder: CredentialHolder = ORG_HOLDER): string =>
    holder === ORG_HOLDER ? `os-playground/app-credential/${tenantId}/${appId}/${purpose}` : `os-playground/app-credential/${tenantId}/${appId}/${holder}/${purpose}`;

/** 금고의 자원이 지금 서버 주소에 쓸 수 있는가. 주소를 읽지 못하면 쓰지 않는다 */
export const credentialFits = (credential: Pick<AppCredential, "resource">, serverUrl: string): boolean =>
    credential.resource !== undefined && canonicalResource(serverUrl) !== undefined && resourceCovers(credential.resource, serverUrl);

/**
 * 호출하는 사람이 이 연결을 다루는가. 에이전트 계정의 연결은 에이전트를 등록할 수 있는 사람(`canRegister`)이, 사람의 연결은 그 사람이,
 * 조직 · 배포의 연결은 누구나 다룬다.
 *
 * `holderPerson` 은 연결을 가진 사람(사람의 연결이 아니면 `undefined`), `caller` 는 호출하는 사람의 번호(사람이 아니면 `undefined`)다.
 */
export const ownsConnection = (connection: { readonly agent: boolean; readonly holderPerson: string | undefined }, caller: string | undefined, canRegister: boolean): boolean =>
{
    if (connection.agent)
    {
        return caller !== undefined && canRegister;
    }

    return connection.holderPerson === undefined || (caller !== undefined && caller === connection.holderPerson);
};
