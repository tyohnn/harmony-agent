import { isHarmony } from "./harmony";
import { isDefaultProject } from "./default-project";
import type { Store } from "./store";
import type { TenantUpkeep } from "./store-upkeep";

/**
 * 서버가 뜰 때 조직마다 맞출 것이 남았는지(2026-11-24). 하모니가 없거나, 하모니의 지침이 운영이 정한 지금의 지침과 다르거나,
 * 하모니가 맡지 않은 프로젝트가 있거나, 기본 프로젝트가 덜 선 구성원이 있으면 맞춘다. 맞추는 일은 커널의 `ensureHarmonyAndDefaultProjects` 다.
 *
 * ⚠ 이미 맞춘 조직은 이 판정으로 건너뛴다. 조직이 몇이든 서버가 뜰 때 DB 를 한 번만 오가게 하려는 것이다(`listTenantUpkeep`).
 */
export const upkeepDue = (upkeep: TenantUpkeep, harmonySystem: string): boolean =>
    upkeep.harmony === undefined
    || upkeep.harmony.system !== harmonySystem
    || upkeep.strayProjects > 0
    || upkeep.unsettledMembers.length > 0;

type UpkeepReads = Pick<Store, "listTenants" | "listMembers" | "listAgents" | "listAgentInstances" | "listProjects" | "getSpace">;

/**
 * 메모리 · 파일 DB 의 `listTenantUpkeep`. 조직마다 다른 읽기를 이어 모은다. 프로세스 안이라 오가는 수가 없고, Postgres 는 같은 사실을 질의 하나로 읽는다.
 * 하모니를 찾는 차례는 커널의 `harmonyOf` 와 같다.
 */
export const tenantUpkeepOf = async (store: UpkeepReads): Promise<ReadonlyArray<TenantUpkeep>> =>
{
    const tenants = [...await store.listTenants()].sort((left, right) => left.id.localeCompare(right.id));

    return Promise.all(tenants.map(async (tenant): Promise<TenantUpkeep> =>
    {
        const agent = (await store.listAgents(tenant.id)).find((each) => isHarmony(each.config) && !each.archived);
        const instance = agent === undefined ? undefined : (await store.listAgentInstances(tenant.id, agent.id)).find((each) => each.status !== "archived");
        const harmony = agent === undefined || instance === undefined ? undefined : { instanceId: instance.id, system: agent.config.system ?? "" };
        const projects = await store.listProjects(tenant.id);
        const settled = async (userId: string): Promise<boolean> =>
        {
            const project = projects.find((each) => isDefaultProject(each) && each.createdBy === userId);

            return project !== undefined
                && project.invitees.some((invitee) => invitee.type === "user" && invitee.userId === userId)
                && await store.getSpace(tenant.id, { kind: "project", projectId: project.id }) !== undefined;
        };
        const members = [...await store.listMembers(tenant.id)].map((member) => member.userId).sort();
        const unsettled = (await Promise.all(members.map(async (userId) => ((await settled(userId)) ? undefined : userId)))).filter((userId) => userId !== undefined);

        return {
            tenantId: tenant.id,
            ...(harmony === undefined ? {} : { harmony }),
            strayProjects: projects.filter((project) => project.coordinator.instanceId !== harmony?.instanceId).length,
            unsettledMembers: unsettled,
        };
    }));
};
