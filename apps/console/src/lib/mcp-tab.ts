import { challengeUrl, readChallengeBase } from "@os-playground/apps";
import type { Tone } from "@os-playground/blocks/tone";

import { issueText, type DevConnectorRow, type ScanView } from "./store";

/**
 * 제출 화면 MCP 탭(7c-3)의 순수 규칙. ChatGPT 의 MCP 탭처럼 판의 MCP 서버를 커넥터 등록부의 줄과 잇고, 인증 · 도구 · 도메인 확인의 상태를 짓는다.
 *
 * ⚠ 판과 커넥터는 판이 이은 커넥터 번호가 먼저이고, 없으면 정준 주소(끝의 슬래시 · 호스트의 대소문자를 견주지 않는다)로 찾는다. 커널의 `connectorByUrl` 과 같다.
 */
const canonical = (url: string): string =>
{
    try
    {
        const parsed = new URL(url);

        return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
    }
    catch
    {
        return url.trim().replace(/\/+$/, "");
    }
};

/** 판의 MCP 서버를 등록한 커넥터 */
export const connectorFor = (rows: ReadonlyArray<DevConnectorRow>, version: { readonly connectorId?: string; readonly read: { readonly server: { readonly url: string } } }): DevConnectorRow | undefined =>
    rows.find((row) => row.connector.id === version.connectorId) ?? rows.find((row) => canonical(row.connector.url) === canonical(version.read.server.url));

export interface Badge
{
    readonly label: string;
    readonly tone: Tone;
}

/** 인증 방식의 이름 */
export const authName = (type: DevConnectorRow["connector"]["auth"]["type"] | undefined): string =>
    type === "oauth" ? "OAuth" : type === "api_key" ? "API 키" : "인증 없음";

/** 도구를 읽었는지. 마지막 스캔이 정한다 */
export const toolsBadge = (scan: ScanView | undefined): Badge =>
{
    if (scan === undefined)
    {
        return { label: "스캔 전", tone: "neutral" };
    }

    if (scan.listed)
    {
        return { label: "도구 읽음", tone: "success" };
    }

    return scan.auth === "oauth" ? { label: "로그인 필요", tone: "warning" } : { label: "도구를 읽지 못함", tone: "danger" };
};

/** 도메인 확인의 상태 */
/** 도메인 확인의 처지. 한 번 확인했는데 다시 확인하다 토큰을 찾지 못했으면 `lapsed` 다(커널의 `rescanConnector` 가 상태만 돌리고 확인한 때는 둔다) */
export const domainState = (row: DevConnectorRow | undefined): "none" | "unverified" | "lapsed" | "verified" =>
    row === undefined ? "none" : row.connector.status === "verified" ? "verified" : row.connector.verifiedAt === undefined || row.connector.status === "broken" ? "unverified" : "lapsed";

const DOMAIN_BADGES: Readonly<Record<ReturnType<typeof domainState>, Badge>> = {
    none: { label: "커넥터 등록 필요", tone: "warning" },
    unverified: { label: "도메인 확인 필요", tone: "neutral" },
    lapsed: { label: "도메인 다시 확인 필요", tone: "warning" },
    verified: { label: "도메인 확인됨", tone: "success" },
};

export const domainBadge = (row: DevConnectorRow | undefined): Badge => DOMAIN_BADGES[domainState(row)];

/**
 * 도메인 확인 칸이 보일 도전 주소. 적은 도전 주소가 받는 모양이면 그 origin 의 잘 알려진 주소이고, 비웠으면 서버가 준 주소이며, 받지 않는 모양이면
 * 서버가 준 주소와 함께 까닭을 든다. 판정은 커널이 쓰는 `readChallengeBase` 그대로다.
 */
export const challengePreview = (serverUrl: string, base: string, current: string): { readonly url: string; readonly problem?: string } =>
{
    const given = base.trim();

    if (given === "")
    {
        return { url: challengeUrl(serverUrl) ?? current };
    }

    const read = readChallengeBase(serverUrl, given);

    return read.ok ? { url: challengeUrl(serverUrl, read.origin) ?? current } : { url: current, problem: read.reason };
};

/** 연결 시트에 보일 `mcp.json` 의 서버 한 줄 */
export const serverJson = (url: string): string => JSON.stringify({ type: "streamable-http", url, headers: {} }, null, 2);

/** 내려받을 `mcp.json` 전체 */
export const mcpJsonFile = (name: string, url: string): string => `${JSON.stringify({ mcpServers: { [name]: { type: "streamable-http", url } } }, null, 2)}\n`;

export interface ToolRow
{
    readonly name: string;
    readonly title?: string;
    readonly description?: string;
    readonly badges: ReadonlyArray<Badge>;
    /** 이 도구에 걸린 검사 */
    readonly findings: ReadonlyArray<string>;
}

/** 도구 목록의 줄. 주석은 읽기 · 쓰기 · 지우는 도구 · 화면으로 붙이고, 스캔이 든 것은 그 도구의 줄에 단다 */
export const toolRows = (scan: ScanView | undefined): ReadonlyArray<ToolRow> =>
    (scan?.tools ?? []).map((tool) =>
    {
        const hints = tool.annotations;
        const badges: ReadonlyArray<Badge> = [
            ...(hints?.readOnlyHint === true ? [{ label: "읽기", tone: "info" as const }] : hints?.readOnlyHint === false ? [{ label: "쓰기", tone: "neutral" as const }] : []),
            ...(hints?.destructiveHint === true ? [{ label: "지움", tone: "danger" as const }] : []),
            ...(tool.widget ? [{ label: "화면", tone: "success" as const }] : []),
        ];

        return {
            name: tool.name,
            ...(tool.title === undefined ? {} : { title: tool.title }),
            ...(tool.description === undefined ? {} : { description: tool.description }),
            badges,
            findings: (scan?.issues ?? []).filter((issue) => issue.tool === tool.name).map(issueText),
        };
    });

/** 도구에 매이지 않은 스캔의 발견(닿지 않음 · 로그인 정보를 읽지 못함) */
export const serverFindings = (scan: ScanView | undefined): ReadonlyArray<string> => (scan?.issues ?? []).filter((issue) => issue.tool === undefined).map(issueText);

/** 스토어의 목록이 이 판을 가리키는가와 보일 도구. 보일 도구가 없으면 거르지 않는다(모두 보인다) */
export interface Availability
{
    readonly published: boolean;
    readonly approvedTools?: ReadonlyArray<string>;
}

/** 내 앱 목록의 스토어 목록으로 이 판의 게시 여부를 짓는다 */
export const availabilityOf = (versionId: string, listing: { readonly versionId: string; readonly approvedTools?: ReadonlyArray<string> } | undefined): Availability =>
    listing?.versionId === versionId
        ? { published: true, ...(listing.approvedTools === undefined ? {} : { approvedTools: listing.approvedTools }) }
        : { published: false };

/** 도구 하나가 스토어에서 보이는가. 게시하지 않은 판이면 모두 게시 전이고, 게시한 판에서 보일 도구에 없으면 스토어에 안 보인다 */
export const toolAvailability = (name: string, availability: Availability): Badge =>
    !availability.published
        ? { label: "게시 전", tone: "neutral" }
        : availability.approvedTools === undefined || availability.approvedTools.includes(name)
            ? { label: "게시됨", tone: "success" }
            : { label: "스토어에 안 보여요", tone: "warning" };

/** 마지막으로 확인한 때. 지금과 견주지 않고 그 시각을 적는다(렌더 중에 지금을 읽지 않는다) */
export const checkedLabel = (iso: string, timeZone?: string): string =>
{
    const at = new Date(iso);

    return Number.isNaN(at.getTime())
        ? "알 수 없음"
        : new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(timeZone === undefined ? {} : { timeZone }) }).format(at);
};

/** 콘솔에서 맺은 OAuth 연결(B2)의 한 줄과 단추. 지켜지는 서버(인증이 OAuth)에만 선다 */
export const connectionLine = (row: DevConnectorRow | undefined): { readonly text: string; readonly action: string; readonly ok: boolean } | undefined =>
{
    if (row === undefined || (row.connector.auth.type !== "oauth" && (row.connection?.status ?? "none") === "none"))
    {
        return undefined;
    }

    switch (row.connection?.status ?? "none")
    {
        case "connected":
            return { text: "연결했어요. 다시 스캔하면 이 연결로 도구를 읽어요.", action: "다시 연결", ok: true };
        case "needs-reconnect":
            return { text: "연결이 끊겼어요. 다시 연결해 주세요.", action: "다시 연결", ok: false };
        default:
            return { text: "로그인이 필요한 서버예요. 연결하면 도구를 읽고 검사해요.", action: "연결하기", ok: false };
    }
};

/** 콜백에서 돌아왔을 때 주소에 붙은 `connector-connect` 를 알림 한 줄로 */
export const connectNote = (param: string | null): string | undefined =>
    param === null ? undefined : param === "connected" ? "MCP 서버에 연결하고 다시 스캔했어요." : param === "access_denied" ? "인가 서버에서 연결을 거절했어요." : "연결하지 못했어요. 다시 해 주세요.";
