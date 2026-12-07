import { connection } from "next/server";

import { getAgentInstance, instanceMemory } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/** 인스턴스의 메모리. 저장소 · 지금의 파일들 · 쌓인 버전, 그리고 인스턴스의 이름과 홈 폴더 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const [instance, memory] = await Promise.all([getAgentInstance(id, kernel), instanceMemory(id, kernel)]);

    return instance === undefined || memory === undefined
        ? Response.json({ error: "인스턴스가 없어요." }, { status: 404 })
        : Response.json({ instance: { id: instance.id, name: instance.name, home: instance.home, agentId: instance.agentId }, ...memory });
});
