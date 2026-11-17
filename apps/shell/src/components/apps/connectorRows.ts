import { paths } from "@/lib/paths";

import type { ConnectionInfo } from "./connection";

/**
 * 커넥터 상세의 연결 상태 버전(`ConnectorStatusPanel`)과 그 커넥터를 쓰는 에이전트를 고르는 일.
 *
 * ⚠ 「내 연결」 표(`ConnectorsTable`)는 2026-11-17 에 걷었다. 연결은 「내 앱」 줄의 `···` 와 앱 상세에서 다룬다.
 */
/** 상세에서 가운데 버전을 세울 상태. 붙었거나 연결할 것이 없으면 버전 없이 지금 화면 그대로다 */
export type PanelState = "not-connected" | "needs-reconnect";

export const panelStateOf = (info: ConnectionInfo | undefined): PanelState | undefined =>
{
    const state = info === undefined || !info.protected ? undefined : info.state;

    return state === "not-connected" || state === "needs-reconnect" ? state : undefined;
};

export const PANEL_LABELS = {
    users: "이 커넥터를 쓰는 에이전트",
    brokenTitle: "연결이 끊겼어요",
    disconnect: "연결 끊기",
} as const;

/** 안 붙은 버전의 제목 */
export const idleTitle = (name: string): string => `아직 ${name}에 연결하지 않았어요`;


/** 상세의 가운데 버전에 서는 「이 커넥터를 쓰는 에이전트」 한 줄 */
export interface PanelUser
{
    readonly id: string;
    readonly name: string;
    readonly href?: string;
}

/**
 * 커넥터를 쓰는 에이전트. 에이전트 정의의 MCP 서버 주소가 커넥터의 주소와 같은 것이다. 서버가 에이전트 목록을 읽어 이 함수로 거르고
 * 화면(`ConnectorStatusPanel`)에 값으로 넘긴다.
 */
export const usersOf = (agents: ReadonlyArray<{ readonly id: string; readonly config: { readonly name: string; readonly mcp_servers: ReadonlyArray<{ readonly url: string }> } }>, url: string): ReadonlyArray<PanelUser> =>
    agents
        .filter((agent) => agent.config.mcp_servers.some((server) => server.url === url))
        .map((agent) => ({ id: agent.id, name: agent.config.name, href: paths.agent(agent.id) }));
