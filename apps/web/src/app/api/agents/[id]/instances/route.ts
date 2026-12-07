import { isManaged } from "@os-playground/agents";
import { chooseEnvironment, getAgent, hire } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { readDeployBody } from "../../../_lib/deployBody";
import { asPerson } from "../../../_lib/kernel";

/**
 * 고용한 에이전트를 만든다(코드 안에서는 `hire` · 인스턴스). 에이전트 정의 하나로 인스턴스를 세우고 그 홈 폴더와 메모리 저장소를 새로 만든다.
 *
 * ⚠ 칸은 Managed Agents 의 배포를 따른다(`_lib/deployBody.ts`). 스케줄러 · 웹훅 · 앱 이벤트는 프로젝트의 트리거라(2026-11-18) 옛 몸의
 *    `schedule` · `hookTarget` 이 있으면 400 이다.
 * ⚠ 환경을 선택하지 않으면 만든 사람의 기본 환경을 가리킨다. 없는 환경과 남의 환경은 404, 보관한 환경은 409 다(Managed Agents 의 보관한 환경과 같다).
 * ⚠ 하모니의 에이전트 정의로는 고용하지 못해 409 다. 하모니는 운영이 조직마다 하나만 세운다(2026-11-19).
 */
export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = readDeployBody(await request.json().catch(() => null));

    if (!body.ok)
    {
        return Response.json({ error: body.error }, { status: 400 });
    }

    const { id } = await params;
    const agent = await getAgent(id, kernel);

    if (agent !== undefined && isManaged(agent.config))
    {
        return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
    }

    const environment = await chooseEnvironment(body.value.environmentId, kernel);

    if (environment.kind !== "usable")
    {
        return environment.kind === "missing" ? Response.json({ error: "환경이 없어요." }, { status: 404 }) : Response.json({ error: "보관한 환경은 선택할 수 없어요." }, { status: 409 });
    }

    const instance = await hire(id, body.value, kernel);

    return instance === undefined ? Response.json({ error: "에이전트 정의나 그 버전이 없어요." }, { status: 404 }) : Response.json(instance, { status: 201 });
});
