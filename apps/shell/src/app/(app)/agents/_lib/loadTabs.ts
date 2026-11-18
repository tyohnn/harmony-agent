import { Schema } from "effect";

import { runsBody } from "@/app/api/_lib/runsDigest";
import { GET as statsGet } from "@/app/api/agent-stats/route";
import { GET as agentSessionsGet } from "@/app/api/agents/[id]/sessions/route";
import { GET as deploymentToolsGet } from "@/app/api/deployments/[id]/tool-permissions/route";
import { GET as runsGet } from "@/app/api/instances/[id]/runs/route";
import { SessionStatRow } from "@/lib/agentStats";
import { AgentSession } from "@/lib/agentsApi";
import { DeploymentToolsView } from "@/lib/appCatalog";
import { RunWithSession } from "@/lib/deploymentsApi";
import { paths } from "@/lib/paths";
import { readSent } from "@/lib/request";
import { choiceFrom, type Params } from "@/lib/urlState";

import { callRoute, readRoute } from "../../_lib/route";

/**
 * 에이전트 상세 · 배포된 에이전트 상세의 탭은 주소(`?tab=`)에 두고, 서버가 연 탭의 값만 더 읽는다(2026-11-12, `lib/urlState.ts`). 배포된 에이전트의 「도구 권한」(`?tab=tools`, 2026-11-18)도 그렇다.
 * 구성 탭의 값(도구 한계 · 멀티에이전트 목록 · 메모리 · 앱 이벤트)은 페이지가 늘 읽는다(`loadAgents.ts`).
 *
 * ⚠ 읽지 못한 목록은 비어 있고, 실행 기록은 `undefined` 라 「읽지 못했어요」가 선다.
 * ⚠ 관찰 가능성의 기간도 주소(`?days=`)에 둔다. 선택할 수 있는 기간만 받는다.
 */
export const AGENT_TABS = ["config", "sessions", "deployments", "observability"] as const;

export const STAT_DAYS = ["7", "30", "90"] as const;

export type AgentTabView =
    | { readonly tab: "config" | "deployments" }
    | { readonly tab: "sessions"; readonly sessions: ReadonlyArray<AgentSession> }
    | { readonly tab: "observability"; readonly days: typeof STAT_DAYS[number]; readonly stats: ReadonlyArray<SessionStatRow> };

export const loadAgentTab = async (id: string, search: Params): Promise<AgentTabView> =>
{
    const tab = choiceFrom(search, "tab", AGENT_TABS, "config");

    if (tab === "sessions")
    {
        const sessions = await readRoute(Schema.Array(AgentSession), agentSessionsGet, paths.agentSessionsApi(id), { params: { id } });

        return { tab, sessions: sessions.ok ? sessions.value : [] };
    }

    if (tab === "observability")
    {
        const days = choiceFrom(search, "days", STAT_DAYS, "30");
        const stats = await readRoute(Schema.Array(SessionStatRow), statsGet, paths.agentStatsApi(Number(days)), { params: {} });

        return { tab, days, stats: stats.ok ? stats.value : [] };
    }

    return { tab };
};

export const DEPLOYMENT_TABS = ["config", "tools", "runs"] as const;

export type DeploymentTabView =
    | { readonly tab: "config" }
    | { readonly tab: "tools"; readonly tools: DeploymentToolsView | undefined }
    | { readonly tab: "runs"; readonly runs: ReadonlyArray<RunWithSession> | undefined; readonly digest: string };

export const loadDeploymentTab = async (id: string, search: Params): Promise<DeploymentTabView> =>
{
    const tab = choiceFrom(search, "tab", DEPLOYMENT_TABS, "config");

    if (tab === "config")
    {
        return { tab };
    }

    // ⚠ 「도구 권한」 탭은 앱 서버의 도구 목록을 부르는 느린 읽기라 그 탭을 연 주소에서만 읽는다
    if (tab === "tools")
    {
        const tools = await readRoute(DeploymentToolsView, deploymentToolsGet, paths.deploymentToolPermissionsApi(id), { params: { id } });

        return { tab, tools: tools.ok ? tools.value : undefined };
    }

    // ⚠ 실행 기록의 신호 창구(`…/runs/changes`)와 같은 답으로 지문을 짓는다(`runsBody`). 화면은 이 지문으로 신호를 연다
    const body = await runsBody(await callRoute(runsGet, paths.instanceRunsApi(id), { params: { id } }));
    const runs = await readSent(Schema.Array(RunWithSession), new Response(body.text, { status: body.status }));

    return { tab, runs: runs.ok ? runs.value : undefined, digest: body.digest };
};
