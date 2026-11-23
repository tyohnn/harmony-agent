import { chooseEnvironment, hireListing } from "@os-playground/kernel";

import { readDeployBody } from "../../../_lib/deployBody";
import { asPerson } from "../../../_lib/kernel";

/**
 * 조직에 공유된 에이전트를 고용한다(2026-11-23). 사본 없이 게시본의 마지막 버전을 가리키고, 고용한 사람이 주인이다(커널의 `hireListing`).
 *
 * ⚠ 몸은 에이전트 고용하기와 같다(`_lib/deployBody.ts`). 다만 버전은 고르지 않는다(늘 공유 중인 마지막 버전이다). 버전을 보내면 400 이다.
 * ⚠ 없는 게시본 · 다른 조직의 게시본 · 거둔 게시본은 404 다. 없는 환경과 남의 환경은 404, 보관한 환경은 409 다.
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
        return Response.json({ error: "공유된 에이전트는 버전을 고를 수 없어요." }, { status: 400 });
    }

    const environment = await chooseEnvironment(spec.environmentId, kernel);

    if (environment.kind !== "usable")
    {
        return environment.kind === "missing" ? Response.json({ error: "환경을 찾을 수 없어요. 다른 환경을 골라 주세요." }, { status: 404 }) : Response.json({ error: "보관한 환경이에요. 다른 환경을 골라 주세요." }, { status: 409 });
    }

    const instance = await hireListing((await params).id, spec, kernel);

    return instance === undefined ? Response.json({ error: "공유가 끝난 에이전트예요. 목록에서 다시 골라 주세요." }, { status: 404 }) : Response.json(instance, { status: 201 });
});
