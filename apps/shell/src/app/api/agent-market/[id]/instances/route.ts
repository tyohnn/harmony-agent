import { chooseEnvironment, hireMarketListing } from "@os-playground/kernel";

import { readDeployBody } from "../../../_lib/deployBody";
import { instanceRow } from "../../../_lib/instanceRow";
import { asPerson } from "../../../_lib/kernel";

/**
 * 마켓플레이스의 에이전트를 고용한다(2026-11-23). 사본 없이 심사를 통과해 서 있는 버전을 가리키고, 고용한 사람이 주인이다(커널의 `hireMarketListing`). 조직을 가리지 않는다.
 *
 * ⚠ 몸은 에이전트 고용하기와 같다(`_lib/deployBody.ts`). 버전은 고르지 않고 보내면 400 이다.
 * ⚠ 없는 게시본 · 서 있지 않은 게시본(심사 중 · 거절 · 내림)은 404 다. 없는 환경과 남의 환경은 404, 보관한 환경은 409 다.
 */
type Params = { params: Promise<{ id: string }> };

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = readDeployBody(await request.json().catch(() => null));

    if (!body.ok)
    {
        return Response.json({ error: body.error }, { status: 400 });
    }

    const { agentVersion, ...spec } = body.value;

    if (agentVersion !== undefined)
    {
        return Response.json({ error: "마켓플레이스의 에이전트는 버전을 고를 수 없어요." }, { status: 400 });
    }

    const environment = await chooseEnvironment(spec.environmentId, kernel);

    if (environment.kind !== "usable")
    {
        return environment.kind === "missing" ? Response.json({ error: "환경을 찾을 수 없어요. 다른 환경을 골라 주세요." }, { status: 404 }) : Response.json({ error: "보관한 환경이에요. 다른 환경을 골라 주세요." }, { status: 409 });
    }

    const instance = await hireMarketListing((await params).id, spec, kernel);

    return instance === undefined ? Response.json({ error: "마켓플레이스에서 내려간 에이전트예요. 목록에서 다시 골라 주세요." }, { status: 404 }) : Response.json(instanceRow(instance), { status: 201 });
});
