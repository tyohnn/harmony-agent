import { connection } from "next/server";

import { isHarmony } from "@os-playground/agents";
import { harmonyEntry, listAgents, listAgentInstances } from "@os-playground/kernel";
import { modelById } from "@os-playground/session";

import { asPerson } from "../_lib/kernel";

/**
 * 고용한 인스턴스의 목록. 첫 메시지 화면의 받는 이와 에이전트 › 고용한 에이전트 목록이 읽는다.
 *
 * ⚠ 줄마다 에이전트 정의의 이름 · 지금 버전과, 입력칸의 기본값으로 쓸 모델 · 노력 · 권한 방식을 함께 준다. 에이전트 정의의 모델은 API 의 모델
 *    번호(`claude-opus-5-5`)라 입력칸의 키(`opus-5.5`)로 바꿔 준다.
 * ⚠ 하모니의 줄에는 `harmony: true` 를 단다. 사이드바가 「나」 자리에 세운다(2026-11-08).
 * ⚠ 줄은 호출한 사람이 고용한 에이전트와 하모니뿐이다(2026-11-20). 남이 고용한 에이전트는 조직 소유자에게도 서지 않는다. 하모니는 어느 사람의 것도 아니라 따로 싣는다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const [mine, definitions, harmony] = await Promise.all([listAgentInstances(kernel), listAgents(kernel), harmonyEntry(kernel)]);
    const instances = harmony === undefined ? mine : [harmony.instance, ...mine];
    const agents = harmony === undefined ? definitions : [harmony.agent, ...definitions];

    return Response.json(instances.flatMap((instance) =>
    {
        const agent = agents.find((candidate) => candidate.id === instance.agentId);

        return agent === undefined
            ? []
            : [{
                id: instance.id,
                name: instance.name,
                agentId: agent.id,
                agentName: agent.config.name,
                version: agent.version,
                status: instance.status,
                ...(isHarmony(agent.config) ? { harmony: true } : {}),
                hiredAt: instance.hiredAt,
                model: modelById(agent.config.model.id)?.key ?? agent.config.model.id,
                ...(agent.config.model.effort === undefined ? {} : { effort: agent.config.model.effort }),
                ...(agent.config.permission_mode === undefined ? {} : { mode: agent.config.permission_mode }),
            }];
    }));
});
