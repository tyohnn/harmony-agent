import { connection } from "next/server";

import { listAgents, listInstances } from "@os-playground/kernel";

/**
 * 고용한 인스턴스의 목록. 새 세션의 「누구에게」 고르기가 읽는다.
 *
 * ⚠ 줄마다 정의의 이름 · 지금 버전과, 입력칸의 기본값으로 쓸 모델 · 노력 · 권한 방식을 함께 준다.
 */
export async function GET(): Promise<Response>
{
    await connection();

    const [instances, agents] = await Promise.all([listInstances(), listAgents()]);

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
                model: agent.config.model.id,
                ...(agent.config.model.effort === undefined ? {} : { effort: agent.config.model.effort }),
                ...(agent.config.permissionMode === undefined ? {} : { mode: agent.config.permissionMode }),
            }];
    }));
}
