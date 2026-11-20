"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import type { AgentConfig } from "@os-playground/agents";

import { POST as archivePost } from "@/app/api/agents/[id]/archive/route";
import { PATCH as agentPatch } from "@/app/api/agents/[id]/route";
import { POST as agentsPost } from "@/app/api/agents/route";
import { saveResultOf, type SaveResult } from "@/lib/agentSave";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { callRoute, readRoute } from "./route";

/**
 * 에이전트 정의의 바꾸기(Server Action, 2026-11-12). 만들기 화면 · 탐색의 「추가」 · 상세의 「복제」 · 「에이전트 고용하기」와 상세의 고치기 · 보관이
 * 호출한다(`.claude/rules/data-fetching.md`). 창구의 처리기를 그대로 호출해 관문과 몸의 검증이 창구와 한 길이다.
 *
 * ⚠ 만들면 화면이 새 에이전트(또는 그 에이전트 고용하기)로 옮겨 가므로 다시 그리지 않는다.
 * ⚠ 고치기 · 보관은 그 자리에서 바꾸므로 끝나면 서버가 다시 그린다(`refresh()`). 409(그사이 바뀜 · 보관함)도 다시 그려야 맞다.
 */
const Created = Schema.Struct({ id: Schema.String });

/** 이 구성으로 조직의 에이전트를 만든다 */
export async function createAgentAction(config: AgentConfig): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, agentsPost, paths.agentsApi(), { method: "POST", params: {}, body: config });
}

/**
 * 에이전트를 고친다. 새 버전이 서거나(`saved`), 바뀐 것이 없어 버전이 그대로이거나, 그사이 바뀌었거나(`conflict`) 보관했다(`archived`).
 *
 * ⚠ 409 의 두 갈래(보관 · 그사이 바뀜)는 몸의 `archived` 로 갈리므로 `Sent` 가 아니라 창구의 답을 직접 읽는다(`saveResultOf`).
 */
export async function saveAgentAction(id: string, config: AgentConfig, version: number): Promise<SaveResult>
{
    try
    {
        const response = await callRoute(agentPatch, paths.agentApi(id), { method: "PATCH", params: { id }, body: { config, version } });
        const body: unknown = await response.json().catch(() => null);

        return saveResultOf(response.status, body);
    }
    catch (error)
    {
        console.error(`[shell] 에이전트를 고치다가 멈췄어요(${id})`, error);

        return { kind: "failed" };
    }
    finally
    {
        refresh();
    }
}

const Archived = Schema.Struct({ archived: Schema.Boolean });

/** 에이전트를 보관한다. 보관은 끝이라 되돌리는 길이 없다 */
export async function archiveAgentAction(id: string): Promise<Sent<typeof Archived.Type>>
{
    const sent = await readRoute(Archived, archivePost, paths.agentArchiveApi(id), { method: "POST", params: { id } });

    refresh();

    return sent;
}
