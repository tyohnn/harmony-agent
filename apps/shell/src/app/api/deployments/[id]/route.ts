import { Option, Schema } from "effect";

import { setDeploymentEnvironment } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../_lib/kernel";

/**
 * 고용한 에이전트 하나를 고친다. 가리키는 환경을 바꾼다. 앱 이벤트가 오면 할 일(`hookTarget`)은 2026-11-18 에 걷었다(앱 이벤트는 프로젝트의 트리거).
 *
 * ⚠ 보관한 고용한 에이전트와 하모니는 바꾸지 못해 409 다(하모니는 운영이 관리하고 고용한 에이전트로 보이지 않는다, 2026-11-19). 다른 사람이 만든 프로젝트를 맡은 고용한 에이전트와
 *   다른 사람의 환경이 적힌 고용한 에이전트는 403 `view-only` 다(2026-11-18, 2026-11-20). 없는 환경은 404, 보관한 환경은 409 다.
 * ⚠ 환경을 바꿔도 떠 있는 컴퓨터는 그대로다. 재시작 전까지 옛 환경의 설정으로 떠 있고, 고용한 에이전트 화면이 알린다.
 */
const Patch = Schema.Struct({ environmentId: Schema.String });

export const PATCH = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Patch)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "가리킬 환경을 선택해 주세요." }, { status: 400 });
    }

    const { id } = await params;
    const updated = await setDeploymentEnvironment(id, body.value.environmentId, kernel);

    switch (updated)
    {
        case undefined:
            return Response.json({ error: "고용한 에이전트가 없어요." }, { status: 404 });
        case "archived":
            return Response.json({ error: "보관한 고용한 에이전트는 바꿀 수 없어요." }, { status: 409 });
        case "managed":
            return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
        case "view-only":
            return Response.json({ error: "프로젝트나 지금 적힌 환경을 만든 사람만 이 고용한 에이전트의 환경을 바꿀 수 있어요.", reason: "view-only" }, { status: 403 });
        case "environment_missing":
            return Response.json({ error: "환경이 없어요." }, { status: 404 });
        case "environment_archived":
            return Response.json({ error: "보관한 환경은 선택할 수 없어요." }, { status: 409 });
        default:
            return Response.json(updated);
    }
});
