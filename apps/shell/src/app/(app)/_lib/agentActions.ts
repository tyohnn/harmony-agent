"use server";

import { Schema } from "effect";

import type { AgentConfig } from "@os-playground/agents";

import { POST as agentsPost } from "@/app/api/agents/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 에이전트(정의)의 바꾸기(Server Action, 2026-11-12). 만들기 화면 · 탐색의 「추가」 · 상세의 「복제」 · 「에이전트 배포하기」가 부른다
 * (`.claude/rules/data-fetching.md`). 창구의 처리기를 그대로 불러 관문과 몸의 검증이 창구와 한 길이다.
 *
 * ⚠ 만들면 화면이 새 에이전트(또는 그 배포 만들기)로 옮겨 가므로 다시 그리지 않는다.
 */
const Created = Schema.Struct({ id: Schema.String });

/** 이 구성으로 조직의 에이전트를 만든다 */
export async function createAgentAction(config: AgentConfig): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, agentsPost, paths.agentsApi(), { method: "POST", params: {}, body: config });
}
