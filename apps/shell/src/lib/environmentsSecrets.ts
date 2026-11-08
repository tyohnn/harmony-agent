import { DEFAULT_SECRET_HEADER, type EnvironmentSecretsDraft, type SecretIssueKind } from "@os-playground/agents";

/**
 * 환경 양식의 비밀 줄(2026-11-08): 환경 변수(이름 · 값)와 네트워크 시크릿(호스트 · 헤더 · 값).
 *
 * ⚠ **창구는 값을 돌려주지 않는다.** 그래서 저장한 줄(`saved`)은 값 칸이 비어 있고, 비운 채로 저장하면 지금 값을 그대로 둔다. 새 값을 적으면 바꾼다.
 * ⚠ 줄을 빼고 저장하면 그 비밀을 지운다. 양식은 늘 비밀 전체를 보낸다(`secretsOf`).
 */
export interface EnvVarRow
{
    readonly name: string;
    readonly value: string;
    /** 창구에 이미 저장한 줄이다. 값을 비워 두면 지금 값을 둔다 */
    readonly saved: boolean;
}

export interface NetworkSecretRow
{
    readonly host: string;
    readonly header: string;
    readonly value: string;
    readonly saved: boolean;
}

/** 창구가 돌려준 비밀의 모양(이름 · 호스트 · 헤더). 값은 없다 */
export interface SecretsShown
{
    readonly env_vars: ReadonlyArray<{ readonly name: string }>;
    readonly network: ReadonlyArray<{ readonly host: string; readonly header?: string }>;
}

export const envRowsOf = (secrets: SecretsShown | undefined): ReadonlyArray<EnvVarRow> =>
    (secrets?.env_vars ?? []).map(({ name }) => ({ name, value: "", saved: true }));

export const networkRowsOf = (secrets: SecretsShown | undefined): ReadonlyArray<NetworkSecretRow> =>
    (secrets?.network ?? []).map(({ host, header }) => ({ host, header: header ?? DEFAULT_SECRET_HEADER, value: "", saved: true }));

/** 양식의 줄을 창구에 보낼 초안으로. 값을 비운 줄은 값 칸을 빼서 지금 값을 두게 한다 */
export const secretsOf = (env: ReadonlyArray<EnvVarRow>, network: ReadonlyArray<NetworkSecretRow>): EnvironmentSecretsDraft => ({
    env_vars: env.map((row) => ({ name: row.name.trim(), ...(row.value === "" ? {} : { value: row.value }) })),
    network: network.map((row) => ({ host: row.host.trim(), header: row.header.trim(), ...(row.value === "" ? {} : { value: row.value }) })),
});

const TEXT: Readonly<Record<SecretIssueKind, string>> = {
    invalid_env_name: "이름은 영문이나 _로 시작하고 영문 · 숫자 · _만 써서 128자까지 적어 주세요.",
    reserved_env_name: "PATH · HOME과 ANTHROPIC_ · OS_PLAYGROUND_로 시작하는 이름은 쓸 수 없어요.",
    duplicate_env_name: "같은 이름을 두 번 적었어요.",
    invalid_secret_host: "api.example.com처럼 호스트만 적어 주세요.",
    duplicate_secret_host: "같은 호스트를 두 번 적었어요.",
    invalid_secret_header: "헤더 이름은 영문 · 숫자 · -로 적어 주세요.",
    missing_secret_value: "값을 적어 주세요.",
    secret_value_too_long: "값은 8192자까지 적을 수 있어요.",
    too_many_secrets: "50개까지 적을 수 있어요.",
};

export const secretIssueText = (kind: SecretIssueKind): string => TEXT[kind];
