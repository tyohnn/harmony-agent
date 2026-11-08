import { connection } from "next/server";

import { isMemoryFile, MEMORY_INDEX } from "@os-playground/agents";
import { listAgents, listInstances, listSpace } from "@os-playground/kernel";

import { callerOf } from "../_lib/drive";
import { asPerson } from "../_lib/kernel";

/**
 * 메모리 저장소의 목록. 저장소는 배포마다의 에이전트 공간 `memory/` 폴더다(핵심 메모리 `MEMORY.md` 와 메모리 파일). 저장소의 번호는 배포의 번호다.
 *
 * ⚠ 새 저장소를 따로 두지 않는다. 읽는 판정은 드라이브의 공간 읽기 그대로라, 부른 사람이 읽지 못하는 공간은 빈 저장소로 선다.
 * ⚠ 보관한 배포는 서지 않는다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const [instances, agents] = await Promise.all([listInstances(kernel), listAgents(kernel)]);

    const stores = await Promise.all(instances.filter((instance) => instance.status !== "archived").map(async (instance) =>
    {
        const entries = await listSpace({ kind: "agent", instanceId: instance.id }, callerOf(kernel), kernel);
        const files = (entries ?? []).filter((entry) => entry.shared === undefined && (entry.path === MEMORY_INDEX || isMemoryFile(entry.path)));
        const latest = files.map((entry) => entry.updatedAt).sort().at(-1);

        return {
            id: instance.id,
            name: instance.name,
            agentName: agents.find((agent) => agent.id === instance.agentId)?.config.name ?? "",
            createdAt: instance.hiredAt,
            updatedAt: latest ?? instance.hiredAt,
            files: files.map((entry) => ({ path: entry.path, size: entry.size, updatedAt: entry.updatedAt })),
        };
    }));

    return Response.json(stores);
});
