import { connection } from "next/server";

import { isManaged } from "@os-playground/agents";
import { agentVersions, getAgent, getAgentInstance, hiredListing, hiredMarket } from "@os-playground/kernel";

import { instanceRow } from "../../_lib/instanceRow";
import { asPerson } from "../../_lib/kernel";

/**
 * 고용한 에이전트 하나(고용한 에이전트 상세 화면이 읽는다). 고용한 에이전트의 줄과, 그 고용한 에이전트가 가리키는 에이전트의 이름 · 지금 버전 · 만들어 둔 버전들.
 * 공유받아 고용한 것이면(2026-11-23) 정의 대신 게시본의 이름 · 지금 공유 중인 버전 · 「새 버전」(`newer`)을 싣는다. 받은 사람은 정의를 볼 수 없다.
 * 마켓에서 고용한 것이면 같은 칸(`listing`)에 마켓 게시본의 이름 · 서 있는 버전 · 심사를 통과한 「새 버전」과 올린 쪽의 이름(`publisherName`)을 싣는다.
 *
 * ⚠ 볼 수 없는 고용한 에이전트(다른 조직의 것 · 남이 고용한 것)는 404 다. 에이전트가 사라진 고용한 에이전트는 없다(고용할 때 에이전트가 서 있다).
 * ⚠ 하모니의 내부 줄(agent_instance)도 없는 고용한 에이전트와 같은 404 다(2026-11-19). 하모니는 고용한 에이전트로 보이지 않는다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const deployment = await getAgentInstance(id, kernel);

    if (deployment === undefined)
    {
        return Response.json({ error: "고용한 에이전트를 찾을 수 없어요." }, { status: 404 });
    }

    if (deployment.listingId !== undefined)
    {
        const hired = await hiredListing(deployment, kernel);

        return hired === undefined
            ? Response.json({ error: "고용한 에이전트를 찾을 수 없어요." }, { status: 404 })
            : Response.json({
                deployment: instanceRow(deployment),
                listing: { id: hired.listing.id, name: hired.listing.name, version: hired.listing.version, status: hired.listing.status, ...(hired.newer === undefined ? {} : { newer: hired.newer }) },
            });
    }

    if (deployment.marketListingId !== undefined)
    {
        const hired = await hiredMarket(deployment, kernel);

        return hired === undefined
            ? Response.json({ error: "고용한 에이전트를 찾을 수 없어요." }, { status: 404 })
            : Response.json({
                deployment: instanceRow(deployment),
                listing: { id: hired.entry.id, name: hired.entry.name, version: hired.entry.version ?? hired.version, status: "market", publisherName: hired.entry.publisherName, ...(hired.newer === undefined ? {} : { newer: hired.newer }) },
            });
    }

    const agent = deployment.agentId === undefined ? undefined : await getAgent(deployment.agentId, kernel);

    if (agent === undefined || isManaged(agent.config))
    {
        return Response.json({ error: "고용한 에이전트를 찾을 수 없어요." }, { status: 404 });
    }

    const versions = await agentVersions(agent.id, kernel);

    return Response.json({
        deployment: instanceRow(deployment),
        agent: { id: agent.id, name: agent.config.name, version: agent.version, archived: agent.archived === true, versions: versions.map((item) => item.version) },
    });
});
