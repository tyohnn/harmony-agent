import { Schema } from "effect";

/**
 * 환경의 비밀 두 가지(2026-11-08, `docs/decisions/2026-11-08-금고-대신-환경.md`). Claude 앱 Code 탭의 클라우드 환경처럼 비밀은 환경에 붙는다.
 *
 * - 환경 변수(`env_vars`): 세션의 셸에 들어가는 이름과 값.
 * - 네트워크 시크릿(`network`): 호스트 하나에 묶인 토큰. 그 호스트로 가는 요청의 헤더에만 넣고 에이전트에게는 보이지 않는다.
 *
 * ⚠ **값은 쓰기만 한다.** 받는 모양(`EnvironmentSecretsDraft`)에만 값이 있고, DB 는 봉인한 텍스트(`sealed`)만 두며, 밖으로 내는 모양
 *    (`EnvironmentSecretsView`)에는 이름 · 호스트 · 헤더만 있다. 고칠 때 값을 비워 보내면 같은 이름(호스트)의 봉인한 값을 그대로 둔다.
 * ⚠ 다른 계정을 쓰려면 환경을 하나 더 만든다. 세션 · 배포마다 비밀을 선택하는 곳은 없다.
 */
export const EnvVarDraft = Schema.Struct({
    name: Schema.String,
    /** 비우면 같은 이름의 지금 값을 둔다. 새 이름이면 꼭 적는다 */
    value: Schema.optionalKey(Schema.String),
});

export const NetworkSecretDraft = Schema.Struct({
    host: Schema.String,
    /** 넣을 헤더의 이름. 비우면 `Authorization` 이다 */
    header: Schema.optionalKey(Schema.String),
    /** 헤더의 값(`Bearer sk-…`). 비우면 같은 호스트의 지금 값을 둔다. 새 호스트면 꼭 적는다 */
    value: Schema.optionalKey(Schema.String),
});

export const EnvironmentSecretsDraft = Schema.Struct({
    env_vars: Schema.Array(EnvVarDraft),
    network: Schema.Array(NetworkSecretDraft),
});

export type EnvVarDraft = typeof EnvVarDraft.Type;
export type NetworkSecretDraft = typeof NetworkSecretDraft.Type;
export type EnvironmentSecretsDraft = typeof EnvironmentSecretsDraft.Type;

/** DB 에 두는 모양. 값은 봉인한 텍스트다 */
export interface StoredEnvironmentSecrets
{
    readonly env_vars: ReadonlyArray<{ readonly name: string; readonly sealed: string }>;
    readonly network: ReadonlyArray<{ readonly host: string; readonly header: string; readonly sealed: string }>;
}

/** 밖으로 내는 모양. 값도 봉인한 텍스트도 없다 */
export interface EnvironmentSecretsView
{
    readonly env_vars: ReadonlyArray<{ readonly name: string }>;
    readonly network: ReadonlyArray<{ readonly host: string; readonly header: string }>;
}

export const DEFAULT_SECRET_HEADER = "Authorization";

/** 환경 하나에 둘 수 있는 줄 수(종류마다) · 이름 길이 · 값 길이 */
export const SECRETS_LIMIT = 50;

export const ENV_VAR_NAME_LIMIT = 128;

export const SECRET_VALUE_LIMIT = 8192;

export const emptySecrets = (): StoredEnvironmentSecrets => ({ env_vars: [], network: [] });

export const secretsView = (stored: StoredEnvironmentSecrets | undefined): EnvironmentSecretsView => ({
    env_vars: (stored?.env_vars ?? []).map(({ name }) => ({ name })),
    network: (stored?.network ?? []).map(({ host, header }) => ({ host, header })),
});

/** 셸의 변수 이름. 영문 · `_` 로 시작하고 영문 · 숫자 · `_` 만 쓴다 */
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** HTTP 헤더 이름(RFC 9110 의 token) */
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

/**
 * 덮지 못하는 이름. 실행기가 쓰는 이름(`ANTHROPIC_` · `OS_PLAYGROUND_` · `CLAUDE_` · `PATH` · `HOME`)와, 셸에 넣으면 세션의 트래픽을 실행하거나 코드를 끼워
 * 넣는 이름(프록시 · `NODE_OPTIONS` · `LD_PRELOAD` · `BASH_ENV` 등)이다(보안 리뷰 2026-11-08). 대소문자를 가리지 않는다.
 */
const RESERVED_ENV = /^(ANTHROPIC_|OS_PLAYGROUND_|CLAUDE_)|^(PATH|HOME|SHELL|USER|HTTPS?_PROXY|ALL_PROXY|NO_PROXY|NODE_OPTIONS|NODE_PATH|LD_PRELOAD|LD_LIBRARY_PATH|DYLD_INSERT_LIBRARIES|BASH_ENV|ENV|PROMPT_COMMAND)$/i;

/**
 * 세션에 담아도 되는 환경 변수 이름 · 시크릿 호스트인지. 저장할 때의 검사(`secretIssues`)와 같은 규칙을 담을 때 한 번 더 건다.
 * 규칙이 생기기 전에 적힌 줄이나 DB 에 바로 적힌 줄이 실행기의 이름을 덮거나 와일드카드에 토큰을 묶지 못하게 한다.
 */
export const envNameUsable = (name: string): boolean => name.length <= ENV_VAR_NAME_LIMIT && ENV_NAME.test(name) && !RESERVED_ENV.test(name);

export const secretHostUsable = (host: string, validHost: (host: string) => boolean): boolean => !host.startsWith("*.") && validHost(host);

export type SecretIssueKind =
    | "invalid_env_name"
    | "reserved_env_name"
    | "duplicate_env_name"
    | "invalid_secret_host"
    | "duplicate_secret_host"
    | "invalid_secret_header"
    | "missing_secret_value"
    | "secret_value_too_long"
    | "too_many_secrets";

export interface SecretIssue
{
    readonly kind: SecretIssueKind;
    readonly at: string;
}

const headerOf = (row: NetworkSecretDraft): string => (row.header ?? "").trim() || DEFAULT_SECRET_HEADER;

/**
 * 비밀 초안의 고칠 곳. `validHost` 는 환경의 허용 호스트와 같은 검사를 넘겨받는다(맨 이름이나 `*.example.com`).
 * `existing` 은 지금 봉인해 둔 줄이다. 값을 비운 줄은 같은 이름(호스트)이 거기 있어야 받는다.
 */
export const secretIssues = (draft: EnvironmentSecretsDraft, validHost: (host: string) => boolean, existing: StoredEnvironmentSecrets = emptySecrets()): ReadonlyArray<SecretIssue> =>
{
    const names = new Set<string>();
    const hosts = new Set<string>();
    const kept = { env: new Set(existing.env_vars.map((row) => row.name)), host: new Set(existing.network.map((row) => row.host)) };
    const valueIssue = (value: string | undefined, has: boolean, at: string): ReadonlyArray<SecretIssue> =>
    {
        if (value === undefined || value === "")
        {
            return has ? [] : [{ kind: "missing_secret_value", at }];
        }

        return value.length > SECRET_VALUE_LIMIT ? [{ kind: "secret_value_too_long", at }] : [];
    };

    const envs = draft.env_vars.flatMap((row, index): ReadonlyArray<SecretIssue> =>
    {
        const at = `secrets.env_vars.${index}`;
        const name = row.name.trim();

        if (name.length > ENV_VAR_NAME_LIMIT || !ENV_NAME.test(name))
        {
            return [{ kind: "invalid_env_name", at }];
        }

        if (RESERVED_ENV.test(name))
        {
            return [{ kind: "reserved_env_name", at }];
        }

        if (names.has(name))
        {
            return [{ kind: "duplicate_env_name", at }];
        }

        names.add(name);

        return valueIssue(row.value, kept.env.has(name), at);
    });

    const network = draft.network.flatMap((row, index): ReadonlyArray<SecretIssue> =>
    {
        const at = `secrets.network.${index}`;
        const host = row.host.trim().toLowerCase();

        // ⚠ 와일드카드(`*.vercel.app`)는 받지 않는다. 남이 세운 하위 도메인으로 토큰이 가지 않게 호스트 하나에만 묶는다
        if (host.startsWith("*.") || !validHost(host))
        {
            return [{ kind: "invalid_secret_host", at }];
        }

        if (hosts.has(host))
        {
            return [{ kind: "duplicate_secret_host", at }];
        }

        hosts.add(host);

        if (!HEADER_NAME.test(headerOf(row)))
        {
            return [{ kind: "invalid_secret_header", at }];
        }

        return valueIssue(row.value, kept.host.has(host), at);
    });

    const counts: ReadonlyArray<SecretIssue> = [
        ...(draft.env_vars.length > SECRETS_LIMIT ? [{ kind: "too_many_secrets", at: "secrets.env_vars" } as const] : []),
        ...(draft.network.length > SECRETS_LIMIT ? [{ kind: "too_many_secrets", at: "secrets.network" } as const] : []),
    ];

    return [...envs, ...network, ...counts];
};

/**
 * 검사를 지난 초안을 DB 에 둘 모양으로. 값이 있는 줄은 `seal` 로 봉인하고, 값을 비운 줄은 같은 이름(호스트)의 봉인한 텍스트를 그대로 옮긴다.
 * 초안에 없는 줄은 삭제한다. `seal` 은 줄의 키(`env:<이름>` · `host:<호스트>`)를 문맥으로 받는다.
 */
export const sealSecrets = (draft: EnvironmentSecretsDraft, existing: StoredEnvironmentSecrets, seal: (plain: string, slot: string) => string): StoredEnvironmentSecrets =>
{
    const keptEnv = new Map(existing.env_vars.map((row) => [row.name, row.sealed]));
    const keptHost = new Map(existing.network.map((row) => [row.host, row.sealed]));

    return {
        env_vars: draft.env_vars.map((row) =>
        {
            const name = row.name.trim();

            return { name, sealed: row.value === undefined || row.value === "" ? (keptEnv.get(name) ?? "") : seal(row.value, `env:${name}`) };
        }),
        network: draft.network.map((row) =>
        {
            const host = row.host.trim().toLowerCase();

            return { host, header: headerOf(row), sealed: row.value === undefined || row.value === "" ? (keptHost.get(host) ?? "") : seal(row.value, `host:${host}`) };
        }),
    };
};

/**
 * 초안이 지금 비밀을 바꾸는지. 양식은 항상 비밀 전체를 보내므로, 값을 적은 줄이 없고 줄(이름 · 호스트 · 헤더)이 턴까지 같으면 바꾸지 않는 것이다.
 * 비밀을 보내지 않은 초안(`undefined`)도 바꾸지 않는다.
 */
export const secretsChanged = (draft: EnvironmentSecretsDraft | undefined, existing: StoredEnvironmentSecrets): boolean =>
{
    if (draft === undefined)
    {
        return false;
    }

    const filled = [...draft.env_vars, ...draft.network].some((row) => (row.value ?? "") !== "");
    const names = draft.env_vars.map((row) => row.name.trim()).join("\n") !== existing.env_vars.map((row) => row.name).join("\n");
    const hosts = draft.network.map((row) => `${row.host.trim().toLowerCase()} ${headerOf(row)}`).join("\n") !== existing.network.map((row) => `${row.host} ${row.header}`).join("\n");

    return filled || names || hosts;
};

/**
 * 비밀을 바꿀 수 있는 사람(2026-11-08, 사람의 결정): 조직의 소유자와 그 환경을 만든 사람이다. 다른 구성원은 환경의 나머지 칸은 고쳐도 비밀은
 * 넣거나 바꾸거나 삭제하지 못한다. 만든 사람이 적히지 않은 환경(기본 환경 · 칸이 생기기 전의 환경)은 소유자만 바꾼다. 사람 없이 실행되는 경로는 바꾸지 못한다.
 */
export const canEditSecrets = (person: { readonly userId: string; readonly role: string } | undefined, createdBy: string | undefined): boolean =>
    person !== undefined && (person.role === "owner" || (createdBy !== undefined && person.userId === createdBy));
