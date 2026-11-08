import { Option, Schema } from "effect";

import { validHost } from "./environment";

/**
 * 자격 증명 금고(2026-11-08). 조직의 금고가 자격 증명을 담고, 자격 증명은 세 가지다: MCP OAuth · Bearer 토큰 · 환경 변수.
 *
 * ⚠ **값은 쓰기만 한다.** 토큰과 환경 변수의 값은 받은 자리에서 봉인하고(커널의 `vaults.ts`, 앱 자격 증명과 같은 `seal`), 어떤 읽기 길도
 *    돌려주지 않는다. 장부의 줄(`StoredVaultCredential`)은 봉인한 글(`sealed`)을 들고 있지만 밖으로 나가는 모양(`VaultCredentialView`)에는
 *    그 칸이 없고 「값이 있는가」(`hasValue`)만 있다.
 * ⚠ 새 비밀 저장소를 세우지 않는다. 봉인과 열쇠(`KERNEL_VAULT_KEY`)는 앱 OAuth 토큰이 쓰는 것을 그대로 쓴다
 *    (`docs/decisions/2026-11-08-자격-증명-금고.md`).
 * ⚠ 이 파일은 순수한 규칙만 둔다. 봉인 · 장부 · 부름은 커널이 한다.
 */
export const VAULT_NAME_LIMIT = 255;

export const CREDENTIAL_TYPES = ["mcp_oauth", "bearer", "env_var"] as const;

export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

/** 사람에게 보이는 종류의 이름 */
export const CREDENTIAL_TYPE_LABEL: Readonly<Record<CredentialType, string>> = {
    mcp_oauth: "MCP OAuth",
    bearer: "Bearer 토큰",
    env_var: "환경 변수",
};

/** 값의 글자 수 한도. 봉인해서 장부의 한 칸에 두므로 너무 큰 글은 받지 않는다 */
export const SECRET_LIMIT = 8192;

export const ENV_NAME_LIMIT = 128;

export const URL_LIMIT = 2048;

export const HOSTS_LIMIT = 50;

/** 금고. 이름만 든다 */
export interface Vault
{
    readonly id: string;
    readonly tenantId: string;
    readonly name: string;
    /** 만든 사람의 번호. 사람 없이 도는 길이 만들면 없다 */
    readonly createdBy?: string;
    readonly createdAt: string;
    readonly updatedAt: string;
    readonly archivedAt?: string;
}

/** 환경 변수가 나갈 수 있는 곳. 제한이면 허용한 호스트에만 실린다 */
export type CredentialNetworking =
    | { readonly type: "limited"; readonly allowedHosts: ReadonlyArray<string> }
    | { readonly type: "unrestricted" };

/** 환경 변수를 어디에 싣는가. 머리만 싣는 것을 권한다 */
export interface Injection
{
    readonly headers: boolean;
    readonly body: boolean;
}

/** MCP OAuth 의 연결 상태. 연결 전에는 토큰이 없다 */
export type VaultConnectionState = "not_connected" | "connected";

/**
 * 장부의 자격 증명 한 줄. 종류마다 쓰는 칸이 다르다.
 *
 * | 종류 | 칸 |
 * |---|---|
 * | `mcp_oauth` | `serverUrl` · `connection` |
 * | `bearer` | `serverUrl` · `sealed`(토큰) |
 * | `env_var` | `envName` · `sealed`(값) · `networking` · `injection` · `acknowledged` |
 *
 * ⚠ `sealed` 는 봉인한 글이다. 풀 수 있는 곳은 커널의 `vaults.ts` 뿐이고, 밖으로 내는 모양은 `credentialView` 가 그 칸을 걷는다.
 */
export interface StoredVaultCredential
{
    readonly id: string;
    readonly tenantId: string;
    readonly vaultId: string;
    readonly name: string;
    readonly type: CredentialType;
    readonly serverUrl?: string;
    readonly envName?: string;
    readonly sealed?: string;
    readonly connection?: VaultConnectionState;
    readonly networking?: CredentialNetworking;
    readonly injection?: Injection;
    readonly acknowledged?: boolean;
    readonly lastUsedAt?: string;
    readonly createdAt: string;
    readonly updatedAt: string;
    readonly archivedAt?: string;
}

/** 밖으로 나가는 자격 증명. 값도 봉인한 글도 없고 「값이 있는가」만 있다 */
export type VaultCredentialView = Omit<StoredVaultCredential, "sealed"> & { readonly hasValue: boolean };

export const credentialView = (stored: StoredVaultCredential): VaultCredentialView =>
{
    const { sealed, ...rest } = stored;

    return { ...rest, hasValue: sealed !== undefined };
};

/** 사람이 적은 자격 증명. 값(`token` · `value`)이 들어 있어 받은 자리에서 봉인하고 버린다 */
export type CredentialDraft =
    | { readonly type: "mcp_oauth"; readonly name?: string; readonly serverUrl: string }
    | { readonly type: "bearer"; readonly name?: string; readonly serverUrl: string; readonly token: string }
    | {
        readonly type: "env_var";
        readonly name?: string;
        readonly envName: string;
        readonly value: string;
        readonly networking: CredentialNetworking;
        readonly injection: Injection;
        readonly acknowledged: boolean;
    };

const Networking = Schema.Union([
    Schema.Struct({ type: Schema.Literal("limited"), allowedHosts: Schema.Array(Schema.String) }),
    Schema.Struct({ type: Schema.Literal("unrestricted") }),
]);

const CredentialDraftSchema = Schema.Union([
    Schema.Struct({ type: Schema.Literal("mcp_oauth"), name: Schema.optionalKey(Schema.String), serverUrl: Schema.String }),
    Schema.Struct({ type: Schema.Literal("bearer"), name: Schema.optionalKey(Schema.String), serverUrl: Schema.String, token: Schema.String }),
    Schema.Struct({
        type: Schema.Literal("env_var"),
        name: Schema.optionalKey(Schema.String),
        envName: Schema.String,
        value: Schema.String,
        networking: Networking,
        injection: Schema.Struct({ headers: Schema.Boolean, body: Schema.Boolean }),
        acknowledged: Schema.Boolean,
    }),
]);

const decodeDraft = Schema.decodeUnknownOption(CredentialDraftSchema);

/** 받은 JSON 을 자격 증명 초안으로 읽는다. 모양이 다르면 `undefined` 다 */
export const decodeCredentialDraft = (input: unknown): CredentialDraft | undefined =>
{
    const decoded = decodeDraft(input);

    return Option.isSome(decoded) ? decoded.value : undefined;
};

export type CredentialIssueKind =
    | "name_too_long"
    | "url_invalid"
    | "token_missing"
    | "value_missing"
    | "secret_too_long"
    | "env_name_invalid"
    | "hosts_missing"
    | "host_invalid"
    | "host_duplicate"
    | "injection_missing"
    | "not_acknowledged";

export interface CredentialIssue
{
    readonly kind: CredentialIssueKind;
    readonly at: string;
}

/** 금고 이름의 앞뒤 빈칸을 걷고 재어 본다. 고칠 곳이 있으면 그 까닭을 준다 */
export const vaultNameIssue = (name: string): "empty" | "too_long" | undefined =>
{
    const text = name.trim();

    if (text === "")
    {
        return "empty";
    }

    return text.length > VAULT_NAME_LIMIT ? "too_long" : undefined;
};

/** 주소 모양. `http(s)` 이고 호스트가 있어야 한다. 사용자 정보(`user:pw@`)는 비밀이 주소에 새므로 받지 않는다 */
export const validServerUrl = (text: string): boolean =>
{
    if (text.length === 0 || text.length > URL_LIMIT)
    {
        return false;
    }

    try
    {
        const url = new URL(text);

        return (url.protocol === "https:" || url.protocol === "http:") && url.hostname !== "" && url.username === "" && url.password === "";
    }
    catch
    {
        return false;
    }
};

/** 허용 호스트 입력(쉼표나 줄바꿈으로 나눈 글)을 호스트 목록으로 */
export const parseHosts = (text: string): ReadonlyArray<string> => text.split(/[\s,]+/).map((host) => host.trim().toLowerCase()).filter((host) => host !== "");

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * 초안의 고칠 곳. 비어 있으면 받을 수 있다.
 *
 * ⚠ 환경 변수는 조직에 공유된다는 것을 알고 책임진다고 확인해야(`acknowledged`) 받는다. 제한한 네트워크는 호스트가 하나 이상이어야 하고,
 *    머리와 본문 가운데 하나에는 실어야 한다.
 */
export const credentialIssues = (draft: CredentialDraft): ReadonlyArray<CredentialIssue> =>
{
    const name: ReadonlyArray<CredentialIssue> = (draft.name?.trim().length ?? 0) > VAULT_NAME_LIMIT ? [{ kind: "name_too_long", at: "name" }] : [];

    if (draft.type === "mcp_oauth")
    {
        return [...name, ...(validServerUrl(draft.serverUrl.trim()) ? [] : [{ kind: "url_invalid", at: "serverUrl" } as const])];
    }

    if (draft.type === "bearer")
    {
        const secret: ReadonlyArray<CredentialIssue> = draft.token.trim() === "" ? [{ kind: "token_missing", at: "token" }] : draft.token.length > SECRET_LIMIT ? [{ kind: "secret_too_long", at: "token" }] : [];

        return [...name, ...(validServerUrl(draft.serverUrl.trim()) ? [] : [{ kind: "url_invalid", at: "serverUrl" } as const]), ...secret];
    }

    const envName: ReadonlyArray<CredentialIssue> = draft.envName.length > 0 && draft.envName.length <= ENV_NAME_LIMIT && ENV_NAME.test(draft.envName) ? [] : [{ kind: "env_name_invalid", at: "envName" }];
    const value: ReadonlyArray<CredentialIssue> = draft.value === "" ? [{ kind: "value_missing", at: "value" }] : draft.value.length > SECRET_LIMIT ? [{ kind: "secret_too_long", at: "value" }] : [];
    const hosts = draft.networking.type === "limited" ? draft.networking.allowedHosts.map((host) => host.trim().toLowerCase()) : [];
    const hostIssues: ReadonlyArray<CredentialIssue> = draft.networking.type !== "limited"
        ? []
        : hosts.length === 0
            ? [{ kind: "hosts_missing", at: "networking.allowedHosts" }]
            : hosts.flatMap((host, index): ReadonlyArray<CredentialIssue> =>
            {
                const at = `networking.allowedHosts.${index}`;

                if (!validHost(host))
                {
                    return [{ kind: "host_invalid", at }];
                }

                return hosts.indexOf(host) === index ? [] : [{ kind: "host_duplicate", at }];
            });
    const injection: ReadonlyArray<CredentialIssue> = draft.injection.headers || draft.injection.body ? [] : [{ kind: "injection_missing", at: "injection" }];
    const acknowledged: ReadonlyArray<CredentialIssue> = draft.acknowledged ? [] : [{ kind: "not_acknowledged", at: "acknowledged" }];

    return [...name, ...envName, ...value, ...(draft.networking.type === "limited" && hosts.length > HOSTS_LIMIT ? [{ kind: "hosts_missing", at: "networking.allowedHosts" } as const] : []), ...hostIssues, ...injection, ...acknowledged];
};

/** 이름을 비워 두면 서버 주소의 호스트나 변수 이름이 이름이 된다 */
export const credentialName = (draft: CredentialDraft): string =>
{
    const given = draft.name?.trim() ?? "";

    if (given !== "")
    {
        return given;
    }

    if (draft.type === "env_var")
    {
        return draft.envName;
    }

    try
    {
        return new URL(draft.serverUrl.trim()).hostname;
    }
    catch
    {
        return "자격 증명";
    }
};

/** 호스트 목록을 정리한다: 소문자로, 겹침을 걷는다 */
export const cleanHosts = (hosts: ReadonlyArray<string>): ReadonlyArray<string> => [...new Set(hosts.map((host) => host.trim().toLowerCase()).filter((host) => host !== ""))];

/** 금고를 고르는 자리(배포 · 세션)가 쓰는 한 줄. 보관하지 않은 금고만 낸다 */
export interface VaultChoice
{
    readonly id: string;
    readonly name: string;
    readonly credentials: number;
}
