import { categoryAliases } from "@os-playground/apps";

import type { ConnectionInfo } from "@/components/apps/connection";
import { panelStateOf } from "@/components/apps/connectorRows";

/**
 * 커넥터 상세 화면의 순수 판정: 옆 정보 칸 만들기 · 연도월 텍스트 · 도구 칩 자르기 · 헤더의 상태 버튼 고르기. 화면(`ConnectorSidebar` · `ConnectorTools` ·
 * `ConnectorHeader`)은 여기서 나온 값을 그리기만 한다.
 *
 * ⚠ 옆 정보는 **값이 없는 칸을 내지 않는다.** 빈 줄이나 「정보 없음」을 그리지 않는다. 지원 · 개인정보 링크는 확인된 값이 없어 만들지 않는다.
 */

/** 도구 칩이 처음 보이는 수. 3열 여섯 줄이다 */
export const TOOL_CHIP_LIMIT = 18;

/** 도구 칩 목록을 자른다. 모두 보기를 눌렀으면(`expanded`) 전부 보이고, 아니면 앞 열여덟 개만 보이며 `hidden` 이 가려진 수다 */
export const visibleTools = <Tool>(tools: ReadonlyArray<Tool>, expanded: boolean): { readonly shown: ReadonlyArray<Tool>; readonly hidden: number } =>
    expanded || tools.length <= TOOL_CHIP_LIMIT ? { shown: tools, hidden: 0 } : { shown: tools.slice(0, TOOL_CHIP_LIMIT), hidden: tools.length - TOOL_CHIP_LIMIT };

/** 「2025년 11월」 꼴. 읽을 수 없는 값이면 `undefined` 다. 달력은 UTC 로 읽어 어느 시간대에서 열어도 같다 */
export const addedLabel = (createdAt: string | undefined): string | undefined =>
{
    if (createdAt === undefined)
    {
        return undefined;
    }

    const at = new Date(createdAt);

    return Number.isNaN(at.getTime()) ? undefined : `${at.getUTCFullYear()}년 ${at.getUTCMonth() + 1}월`;
};

export type SideValue =
    | { readonly kind: "text"; readonly text: string }
    | { readonly kind: "link"; readonly text: string; readonly href: string }
    | { readonly kind: "chips"; readonly chips: ReadonlyArray<string> }
    | { readonly kind: "code"; readonly text: string }
    | { readonly kind: "links"; readonly links: ReadonlyArray<{ readonly text: string; readonly href?: string }> };

export type SideKey = "publisher" | "categories" | "capability" | "login" | "url" | "added" | "learn" | "users";

export interface SideField
{
    readonly key: SideKey;
    readonly label: string;
    readonly value: SideValue;
}

export interface SideInput
{
    readonly connector: {
        readonly name: string;
        readonly url: string;
        readonly owner: { readonly kind: "platform" | "publisher" };
        readonly category?: string | undefined;
        readonly docsUrl?: string | undefined;
        readonly createdAt?: string | undefined;
    };
    readonly methods: ReadonlyArray<"oauth" | "api_key">;
    /** 마지막 스캔의 도구. 스캔이 없으면 `undefined` */
    readonly tools: ReadonlyArray<{ readonly widget: boolean }> | undefined;
    /** 이 커넥터를 쓰는 에이전트 */
    readonly users: ReadonlyArray<{ readonly id: string; readonly name: string; readonly href?: string | undefined }>;
}

const originOf = (url: string): string | undefined =>
{
    try
    {
        return new URL(url).origin;
    }
    catch
    {
        return undefined;
    }
};

/** 카테고리 칩. 주제 별칭 표에서 최대 셋이고 표에 이어진 것이 없으면 원래 텍스트 하나다 */
const categoryChips = (category: string | undefined): ReadonlyArray<string> =>
{
    if (category === undefined || category.trim() === "")
    {
        return [];
    }

    const topics = categoryAliases(category, "topic").slice(0, 3);

    return topics.length === 0 ? [category] : topics;
};

/** 옆 정보의 칸들. 순서는 만든 곳 · 카테고리 · 기능 · 로그인 · 커넥터 주소 · 추가한 날 · 더 알아보기 · 쓰는 에이전트다 */
export const sideFields = ({ connector, methods, tools, users }: SideInput): ReadonlyArray<SideField> =>
{
    const fields: Array<SideField> = [];
    const origin = connector.docsUrl === undefined ? undefined : originOf(connector.docsUrl);

    if (connector.owner.kind === "publisher")
    {
        fields.push({ key: "publisher", label: "만든 곳", value: { kind: "text", text: "내 조직" } });
    }
    else if (origin !== undefined)
    {
        fields.push({ key: "publisher", label: "만든 곳", value: { kind: "link", text: connector.name, href: origin } });
    }
    else
    {
        fields.push({ key: "publisher", label: "만든 곳", value: { kind: "text", text: connector.name } });
    }

    const chips = categoryChips(connector.category);

    if (chips.length > 0)
    {
        fields.push({ key: "categories", label: "카테고리", value: { kind: "chips", chips } });
    }

    if (tools?.some((tool) => tool.widget) === true)
    {
        fields.push({ key: "capability", label: "기능", value: { kind: "text", text: "채팅 내 UI" } });
    }

    fields.push({ key: "login", label: "로그인", value: { kind: "text", text: methods.length === 0 ? "필요 없음" : "필요" } });
    fields.push({ key: "url", label: "커넥터 주소", value: { kind: "code", text: connector.url } });

    const added = addedLabel(connector.createdAt);

    if (added !== undefined)
    {
        fields.push({ key: "added", label: "추가한 날", value: { kind: "text", text: added } });
    }

    if (connector.docsUrl !== undefined)
    {
        fields.push({ key: "learn", label: "더 알아보기", value: { kind: "links", links: [{ text: "문서", href: connector.docsUrl }] } });
    }

    if (users.length > 0)
    {
        fields.push({ key: "users", label: "쓰는 에이전트", value: { kind: "links", links: users.map((user) => ({ text: user.name, ...(user.href === undefined ? {} : { href: user.href }) })) } });
    }

    return fields;
};

/** 헤더 오른쪽의 상태 버튼. `connect` · `reconnect` 는 어느 연결(`appId`)을 맺는지를 함께 가리킨다 */
export type HeaderStatus =
    | { readonly kind: "install"; readonly label: "설치하기" }
    | { readonly kind: "connected"; readonly label: "연결됨" }
    | { readonly kind: "connect"; readonly label: "연결하기"; readonly appId: string }
    | { readonly kind: "reconnect"; readonly label: "다시 연결하기"; readonly appId: string };

/**
 * 설치 전이면 설치하기다. 설치한 뒤에는 손볼 연결을 먼저 가리킨다: 끊긴 연결 → 안 붙은 연결 → 모두 붙었으면 연결됨.
 * 연결할 것이 없는 커넥터(`protected: false`)와 상태를 읽지 못한 연결은 손볼 것이 없으니 연결됨으로 본다.
 */
export const headerStatus = (installed: boolean, connections: ReadonlyArray<{ readonly appId: string; readonly info: ConnectionInfo | undefined }>): HeaderStatus =>
{
    if (!installed)
    {
        return { kind: "install", label: "설치하기" };
    }

    const broken = connections.find(({ info }) => panelStateOf(info) === "needs-reconnect");

    if (broken !== undefined)
    {
        return { kind: "reconnect", label: "다시 연결하기", appId: broken.appId };
    }

    const idle = connections.find(({ info }) => panelStateOf(info) === "not-connected");

    return idle === undefined ? { kind: "connected", label: "연결됨" } : { kind: "connect", label: "연결하기", appId: idle.appId };
};
