import { isManaged, type AgentConfig } from "@os-playground/agents";

import { paths } from "@/lib/paths";

import type { ConnectionInfo } from "./connection";

/**
 * 커넥터 「내 항목」 표의 줄을 선택하고 늘어놓는 일. 화면(`ConnectorsTable`)과 상세의 상태 버전(`ConnectorStatusPanel`)이 함께 쓴다.
 *
 * ⚠ 줄은 연결 하나다. 한 커넥터에 연결이 여럿(「다른 계정 연결하기」)이면 연결마다 줄이 선다. 앱 번호는 연결의 것이다.
 * ⚠ 칸 하나는 조직 연결이거나 내 연결이다. 연결할 것이 없는 커넥터(`protected: false`)는 두 칸 모두 「없음」이고, 붙은 것과 같은 패키지에 든다.
 * ⚠ 정렬은 손볼 것(다시 연결해야 하는 줄) → 붙은 것(이름순) → 안 붙은 것(이름순)이다. 이름이 같으면 앱 번호로 가른다.
 */
export type CellState = "pending" | "none" | "connected" | "needs-reconnect" | "not-connected";

/** 줄이 든 묶음. 작은 쪽이 위다 */
export type RowGroup = "attention" | "connected" | "idle";

export type ConnectorKind = "builtin" | "own";

export interface ConnectorRow
{
    readonly appId: string;
    readonly slug: string;
    readonly name: string;
    readonly logo?: string | undefined;
    readonly kind: ConnectorKind;
    /** 조직 전체 연결. 아직 읽지 못했으면 `undefined` */
    readonly org: ConnectionInfo | undefined;
    /** 내 연결. 아직 읽지 못했으면 `undefined` */
    readonly mine: ConnectionInfo | undefined;
}

export const KIND_LABELS: Readonly<Record<ConnectorKind, string>> = { builtin: "기본 제공", own: "내 커넥터" };

/** 커넥터를 만든 쪽이 플랫폼이면 기본 제공, 조직이 올렸으면 내 커넥터 */
export const kindOf = (owner: "platform" | "publisher"): ConnectorKind => (owner === "platform" ? "builtin" : "own");

/** 칸 하나의 상태. 읽기 전이면 `pending`, 연결할 것이 없으면 `none` */
export const cellState = (info: ConnectionInfo | undefined): CellState =>
    info === undefined ? "pending" : !info.protected ? "none" : info.state;

/** 줄이 든 묶음. 두 칸 가운데 하나라도 다시 연결해야 하면 손볼 것이고, 하나라도 붙었거나 연결할 것이 없으면 붙은 것이다 */
export const groupOf = (row: Pick<ConnectorRow, "org" | "mine">): RowGroup =>
{
    const cells = [cellState(row.org), cellState(row.mine)];

    if (cells.includes("needs-reconnect"))
    {
        return "attention";
    }

    return cells.includes("connected") || cells.includes("none") ? "connected" : "idle";
};

const ORDER: Readonly<Record<RowGroup, number>> = { attention: 0, connected: 1, idle: 2 };

/** 묶음 → 이름(가나다순) → 앱 번호. 읽기 전의 칸은 안 붙은 것으로 센다 */
export const sortRows = <Row extends Pick<ConnectorRow, "org" | "mine" | "name" | "appId">>(rows: ReadonlyArray<Row>): ReadonlyArray<Row> =>
    [...rows].sort((left, right) =>
        ORDER[groupOf(left)] - ORDER[groupOf(right)]
        || left.name.localeCompare(right.name, "ko")
        || left.appId.localeCompare(right.appId));

/** 상세에서 가운데 버전을 세울 상태. 붙었거나 연결할 것이 없으면 버전 없이 지금 화면 그대로다 */
export type PanelState = "not-connected" | "needs-reconnect";

export const panelStateOf = (info: ConnectionInfo | undefined): PanelState | undefined =>
{
    const state = cellState(info);

    return state === "not-connected" || state === "needs-reconnect" ? state : undefined;
};

export const PANEL_LABELS = {
    users: "이 커넥터를 쓰는 에이전트",
    brokenTitle: "연결이 끊겼어요",
    disconnect: "연결 끊기",
} as const;

/** 안 붙은 버전의 제목 */
export const idleTitle = (name: string): string => `아직 ${name}에 연결하지 않았어요`;

export const COLUMN_LABELS = { connector: "커넥터", kind: "종류", org: "조직 연결", mine: "내 연결" } as const;

/** 상세의 가운데 버전에 서는 「이 커넥터를 쓰는 에이전트」 한 줄 */
export interface PanelUser
{
    readonly id: string;
    readonly name: string;
    readonly href?: string;
}

/**
 * 커넥터를 쓰는 에이전트. 에이전트 정의의 앱 칸에 그 커넥터의 연결(앱 번호)이 적힌 것이다(2026-11-18, 에이전트 정의는 MCP 서버를 적지 않는다).
 * 앱 칸이 없는 옛 에이전트 정의는 설치한 앱을 모두 싣으므로 쓰는 것으로 센다. 서버가 에이전트 목록을 읽어 이 함수로 거르고 화면(`ConnectorStatusPanel`)에 값으로 넘긴다.
 * ⚠ 하모니도 쓰는 에이전트로 서지만 링크가 없다. 하모니는 운영이 관리하는 에이전트라 상세를 열지 않는다(2026-11-19).
 */
export const usersOf = (agents: ReadonlyArray<{ readonly id: string; readonly config: { readonly name: string; readonly apps?: ReadonlyArray<string> } & Pick<AgentConfig, "metadata"> }>, appId: string): ReadonlyArray<PanelUser> =>
    agents
        .filter((agent) => agent.config.apps === undefined || agent.config.apps.includes(appId))
        .map((agent) => ({ id: agent.id, name: agent.config.name, ...(isManaged(agent.config) ? {} : { href: paths.agent(agent.id) }) }));
