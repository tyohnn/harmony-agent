import { canonicalResource, resourceCovers } from "./oauth-discovery";
import { coversScope } from "./oauth-flow";

/**
 * 앱의 자격 증명 금고(7b-2). 테넌트 하나 · 앱 하나에 한 줄이고, 장부의 포트(`@os-playground/agents` 의 `Store`)가 이 모양을 둔다.
 *
 * ⚠ **토큰과 비밀은 봉인한 글(`sealed` · `pending`)로만 둔다.** 장부는 그 글을 풀지 않고 받은 그대로 돌려준다. 봉인과 풀기는 커널이
 *    `KERNEL_VAULT_KEY` 로 한다(`packages/kernel/src/vault.ts`). 화면 · 모델 · 앱의 화면에는 봉인한 글도 토큰도 나가지 않는다.
 * ⚠ 봉인하지 않은 칸(상태 · issuer · 클라이언트 번호 · 자원 · 범위 · 끝나는 때)은 비밀이 아니다. 화면이 연결 상태를 그리고, 커널이 토큰을
 *    어느 서버에 보내도 되는지 고르는 데 쓴다.
 */
export type CredentialStatus = "pending" | "connected" | "needs-reconnect";

/** 다시 연결해야 하는 까닭 */
export type ReconnectReason = "expired" | "revoked" | "scope" | "server-changed" | "unreadable";

export interface AppCredential
{
    readonly tenantId: string;
    readonly appId: string;
    /**
     * 자격 증명의 종류(7c-1). 없으면 `oauth` 다. `token` 은 사람이 붙여 넣은 API 키를 봉인한 줄이고 갱신 · 철회가 없다. 봉인한 글은
     * `{ token }` 하나다(`TokenKey`)
     */
    readonly kind?: "oauth" | "token";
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
    /** 서버가 더 필요하다고 한 범위까지 더한 범위(단계 올리기). 다시 연결할 때 이 범위를 청한다 */
    readonly requiredScope?: string;
    readonly expiresAt?: string;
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
    /** 키를 넣어 연결했으면 `api_key` 다. OAuth 로 연결했으면 칸이 없다 */
    readonly method?: "api_key";
    readonly reason?: ReconnectReason;
    readonly scope?: string;
    readonly expiresAt?: string;
}

/**
 * 화면에 보일 연결 상태. 토큰이 없으면 연결하지 않은 것이고, 앱 서버의 주소가 토큰의 자원 밖으로 바뀌었으면 다시 연결해야 한다.
 *
 * ⚠ 서버가 더 필요하다고 한 범위를 받은 범위가 담지 못하면 다시 연결해야 한다(단계 올리기는 사람이 다시 동의해야 이뤄진다).
 */
export const connectionView = (credential: AppCredential | undefined, serverUrl: string): ConnectionView =>
{
    if (credential === undefined || credential.sealed === undefined || credential.status === "pending")
    {
        return { state: "not-connected" };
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

    if (credential.kind === "token")
    {
        return { state: "connected", method: "api_key" };
    }

    if (!coversScope(credential.scope, credential.requiredScope))
    {
        return { state: "needs-reconnect", reason: "scope", ...scope };
    }

    return { state: "connected", ...scope, ...(credential.expiresAt === undefined ? {} : { expiresAt: credential.expiresAt }) };
};

/** 봉인한 글을 앱과 쓰임에 묶는 문맥. 다른 앱의 줄이나 다른 쓰임의 글로 바꿔 끼우면 풀리지 않는다 */
export const sealContext = (tenantId: string, appId: string, purpose: "tokens" | "pending"): string => `os-playground/app-credential/${tenantId}/${appId}/${purpose}`;

/** 금고의 자원이 지금 서버 주소에 쓸 수 있는가. 주소를 읽지 못하면 쓰지 않는다 */
export const credentialFits = (credential: Pick<AppCredential, "resource">, serverUrl: string): boolean =>
    credential.resource !== undefined && canonicalResource(serverUrl) !== undefined && resourceCovers(credential.resource, serverUrl);
