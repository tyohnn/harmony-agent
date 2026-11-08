import { Schema } from "effect";

import type { CredentialDraft, CredentialIssue } from "@os-playground/agents";

import { json, read, send, type Sent } from "./request";

/**
 * 자격 증명 금고 창구를 부르는 함수들. 받은 JSON 은 Schema 로 읽는다.
 *
 * ⚠ **값(토큰 · 환경 변수의 값)은 보내기만 하고 어떤 답에도 돌아오지 않는다.** 답의 줄에는 값이 있는지(`hasValue`)만 있다.
 * ⚠ 배포 · 세션 양식이 금고를 고르는 자리는 `listVaultChoices` 를 쓴다(보관하지 않은 금고의 번호 · 이름 · 줄 수).
 */
const API = "/api/vaults";

export const VaultRow = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    createdBy: Schema.optionalKey(Schema.String),
    createdAt: Schema.String,
    updatedAt: Schema.String,
    archivedAt: Schema.optionalKey(Schema.String),
});

export type VaultRow = typeof VaultRow.Type;

export const VaultSummary = Schema.Struct({ vault: VaultRow, createdByName: Schema.optionalKey(Schema.String), credentials: Schema.Number });

export type VaultSummary = typeof VaultSummary.Type;

const CredentialType = Schema.Literals(["mcp_oauth", "bearer", "env_var"]);

export const CredentialRow = Schema.Struct({
    id: Schema.String,
    vaultId: Schema.String,
    name: Schema.String,
    type: CredentialType,
    serverUrl: Schema.optionalKey(Schema.String),
    envName: Schema.optionalKey(Schema.String),
    connection: Schema.optionalKey(Schema.Literals(["not_connected", "connected"])),
    networking: Schema.optionalKey(Schema.Union([
        Schema.Struct({ type: Schema.Literal("limited"), allowedHosts: Schema.Array(Schema.String) }),
        Schema.Struct({ type: Schema.Literal("unrestricted") }),
    ])),
    injection: Schema.optionalKey(Schema.Struct({ headers: Schema.Boolean, body: Schema.Boolean })),
    acknowledged: Schema.optionalKey(Schema.Boolean),
    hasValue: Schema.Boolean,
    lastUsedAt: Schema.optionalKey(Schema.String),
    createdAt: Schema.String,
    updatedAt: Schema.String,
    archivedAt: Schema.optionalKey(Schema.String),
});

export type CredentialRow = typeof CredentialRow.Type;

export const VaultDetail = Schema.Struct({ vault: VaultRow, createdByName: Schema.optionalKey(Schema.String), credentials: Schema.Number, credentialList: Schema.Array(CredentialRow) });

export type VaultDetail = typeof VaultDetail.Type;

export const VaultChoice = Schema.Struct({ id: Schema.String, name: Schema.String, credentials: Schema.Number });

export type VaultChoice = typeof VaultChoice.Type;

export const McpServer = Schema.Struct({
    slug: Schema.String,
    name: Schema.String,
    url: Schema.String,
    description: Schema.optionalKey(Schema.String),
    logo: Schema.optionalKey(Schema.String),
});

export type McpServer = typeof McpServer.Type;

const Issue = Schema.Struct({ kind: Schema.String, at: Schema.String });

export const listVaults = (): Promise<ReadonlyArray<VaultSummary> | undefined> => read(Schema.Array(VaultSummary), API);

export const vaultDetail = (id: string): Promise<VaultDetail | undefined> => read(VaultDetail, `${API}/${encodeURIComponent(id)}`);

/** 금고를 고르는 자리(배포 · 세션)의 선택지. 보관하지 않은 금고만 온다 */
export const listVaultChoices = (): Promise<ReadonlyArray<VaultChoice> | undefined> => read(Schema.Array(VaultChoice), `${API}/choices`);

export const listMcpServers = async (): Promise<ReadonlyArray<McpServer>> => (await read(Schema.Array(McpServer), `${API}/mcp-servers`)) ?? [];

export const createVault = (name: string): Promise<Sent<VaultRow>> => send(VaultRow, API, json("POST", { name }));

export const renameVault = (id: string, name: string): Promise<Sent<VaultRow>> => send(VaultRow, `${API}/${encodeURIComponent(id)}`, json("PATCH", { name }));

export const archiveVault = (id: string): Promise<Sent<VaultRow>> => send(VaultRow, `${API}/${encodeURIComponent(id)}/archive`, { method: "POST" });

export const deleteVault = (id: string): Promise<Sent<{ readonly deleted: boolean }>> => send(Schema.Struct({ deleted: Schema.Boolean }), `${API}/${encodeURIComponent(id)}`, { method: "DELETE" });

export type CredentialSave =
    | { readonly kind: "saved"; readonly credential: CredentialRow }
    | { readonly kind: "invalid"; readonly issues: ReadonlyArray<CredentialIssue> }
    | { readonly kind: "failed"; readonly error: string };

const InvalidBody = Schema.Struct({ error: Schema.String, issues: Schema.Array(Issue) });

/** 자격 증명을 넣는다. 검사에 걸리면 고칠 곳을 돌려준다. 값은 이 요청의 본문으로만 나간다 */
export const addCredential = async (vaultId: string, draft: CredentialDraft): Promise<CredentialSave> =>
{
    const url = `${API}/${encodeURIComponent(vaultId)}/credentials`;

    try
    {
        const response = await fetch(url, json("POST", draft));
        const body: unknown = await response.json().catch(() => null);

        if (response.status === 400)
        {
            const invalid = Schema.decodeUnknownOption(InvalidBody)(body);

            if (invalid._tag === "Some")
            {
                return { kind: "invalid", issues: invalid.value.issues.flatMap((issue) => (isIssueKind(issue.kind) ? [{ kind: issue.kind, at: issue.at }] : [])) };
            }
        }

        if (!response.ok)
        {
            const message = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }))(body);

            return { kind: "failed", error: message._tag === "Some" ? message.value.error : "다시 해 주세요." };
        }

        const credential = Schema.decodeUnknownOption(CredentialRow)(body);

        return credential._tag === "Some" ? { kind: "saved", credential: credential.value } : { kind: "failed", error: "답을 읽지 못했어요. 다시 해 주세요." };
    }
    catch
    {
        return { kind: "failed", error: "연결이 끊겼어요. 잠시 뒤 다시 해 주세요." };
    }
};

const KINDS: ReadonlyArray<CredentialIssue["kind"]> = [
    "name_too_long", "url_invalid", "token_missing", "value_missing", "secret_too_long", "env_name_invalid", "hosts_missing", "host_invalid", "host_duplicate", "injection_missing", "not_acknowledged",
];

const isIssueKind = (kind: string): kind is CredentialIssue["kind"] => KINDS.some((each) => each === kind);

export const archiveCredential = (vaultId: string, id: string): Promise<Sent<CredentialRow>> =>
    send(CredentialRow, `${API}/${encodeURIComponent(vaultId)}/credentials/${encodeURIComponent(id)}/archive`, { method: "POST" });

export const deleteCredential = (vaultId: string, id: string): Promise<Sent<{ readonly deleted: boolean }>> =>
    send(Schema.Struct({ deleted: Schema.Boolean }), `${API}/${encodeURIComponent(vaultId)}/credentials/${encodeURIComponent(id)}`, { method: "DELETE" });
