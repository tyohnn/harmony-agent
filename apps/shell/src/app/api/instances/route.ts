import { connection } from "next/server";

import { isHarmony } from "@os-playground/agents";
import { listAgents, listInstances } from "@os-playground/kernel";
import { modelById } from "@os-playground/session";

import { asPerson } from "../_lib/kernel";

/**
 * 고용한 인스턴스의 목록. 새 세션의 「누구에게」 고르기와 에이전트 › 배포 목록이 읽는다.
 *
 * ⚠ 줄마다 정의의 이름 · 지금 버전과, 입력칸의 기본값으로 쓸 모델 · 노력 · 권한 방식을 함께 준다. 정의의 모델은 API 의 모델
 *    번호(`claude-opus-5-5`)라 입력칸의 열쇠(`opus-5.5`)로 바꿔 준다.
 * ⚠ 하모니의 줄에는 `harmony: true` 를 단다. 사이드바가 「나」 자리에 세운다(2026-11-08).
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const [instances, agents] = await Promise.all([listInstances(kernel), listAgents(kernel)]);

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
                ...(instance.schedule === undefined ? {} : { schedule: instance.schedule }),
                model: modelById(agent.config.model.id)?.key ?? agent.config.model.id,
                ...(agent.config.model.effort === undefined ? {} : { effort: agent.config.model.effort }),
                ...(agent.config.permission_mode === undefined ? {} : { mode: agent.config.permission_mode }),
            }];
    }));
});
