import { CREDENTIAL_TYPE_LABEL, type CredentialIssue } from "@os-playground/agents";

import type { CredentialRow } from "@/lib/vaultsApi";

/**
 * 금고 화면의 글과 작은 규칙. 번호의 모양 · 인증 칸의 글 · 검사 결과를 칸 아래 한 줄로 옮기기.
 *
 * ⚠ 번호는 Console 의 `vlt_…` · `vcrd_…` 꼴이다. 장부의 번호(UUID)에서 하이픈을 걷고 앞 24자만 보인다.
 */
export const vaultDisplayId = (id: string): string => `vlt_${id.replace(/-/g, "").slice(0, 24)}`;

export const credentialDisplayId = (id: string): string => `vcrd_${id.replace(/-/g, "").slice(0, 24)}`;

/** 「인증」 칸의 글. MCP OAuth 는 연결 상태를 함께 적는다 */
export const authLabel = (credential: Pick<CredentialRow, "type" | "connection">): string =>
{
    const label = CREDENTIAL_TYPE_LABEL[credential.type];

    return credential.type === "mcp_oauth" ? `${label} · ${credential.connection === "connected" ? "연결됨" : "연결 전"}` : label;
};

/** 이름 밑에 보일 보조 글: 서버 주소나 변수 이름 */
export const subtitleOf = (credential: Pick<CredentialRow, "serverUrl" | "envName">): string | undefined => credential.serverUrl ?? credential.envName;

/** 검사에 걸린 칸 하나를 칸 아래 한 줄로 */
export const issueText = (issue: CredentialIssue): string =>
{
    switch (issue.kind)
    {
        case "name_too_long":
            return "이름은 255자까지 적을 수 있어요.";
        case "url_invalid":
            return "https:// 로 시작하는 주소를 적어 주세요.";
        case "token_missing":
            return "토큰을 적어 주세요.";
        case "value_missing":
            return "값을 적어 주세요.";
        case "secret_too_long":
            return "너무 길어요. 8,192자까지 넣을 수 있어요.";
        case "env_name_invalid":
            return "영문 · 숫자 · 밑줄로 적고, 숫자로 시작할 수 없어요.";
        case "hosts_missing":
            return "허용할 호스트를 하나 이상 적어 주세요.";
        case "host_invalid":
            return "호스트 모양이 아니에요. 예: api.example.com";
        case "host_duplicate":
            return "같은 호스트가 겹쳐요.";
        case "injection_missing":
            return "넣을 곳을 하나 이상 골라 주세요.";
        case "not_acknowledged":
            return "공유된다는 것을 확인해 주세요.";
    }
};

/** 칸 이름(`at`)이 이 칸에 해당하는 첫 문제의 글 */
export const issueAt = (issues: ReadonlyArray<CredentialIssue>, prefix: string): string | undefined =>
{
    const found = issues.find((issue) => issue.at === prefix || issue.at.startsWith(`${prefix}.`));

    return found === undefined ? undefined : issueText(found);
};
