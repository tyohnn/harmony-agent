import { Option, Schema } from "effect";

import { setDeploymentEnvironment, setHookTarget } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../_lib/kernel";
import { viewOnlyResponse } from "../../_lib/viewOnly";

/**
 * 배포 하나를 고친다. 웹훅이 오면 새 세션을 열지(`new_session`), 마지막 세션에 이어 말할지(`latest_session`)와, 배포가 가리키는 환경을
 * 바꾼다. 둘 가운데 하나를 준다.
 *
 * ⚠ 보관한 배포와 하모니의 배포는 바꾸지 못해 409 다. 다른 사람이 만든 프로젝트를 맡은 배포는 403 `view-only` 다(2026-11-18). 없는 환경은 404, 보관한 환경은 409 다.
 * ⚠ 환경을 바꿔도 떠 있는 컴퓨터는 그대로다. 재시작 전까지 옛 환경의 설정으로 떠 있고, 배포 화면이 알린다.
 */
const Patch = Schema.Union([
    Schema.Struct({ hookTarget: Schema.Literals(["new_session", "latest_session"]) }),
    Schema.Struct({ environmentId: Schema.String }),
]);

export const PATCH = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Patch)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "바꿀 것을 선택해 주세요." }, { status: 400 });
    }

    const { id } = await params;
    const updated = "environmentId" in body.value ? await setDeploymentEnvironment(id, body.value.environmentId, kernel) : await setHookTarget(id, body.value.hookTarget, kernel);

    switch (updated)
    {
        case undefined:
            return Response.json({ error: "배포가 없어요." }, { status: 404 });
        case "archived":
            return Response.json({ error: "보관한 배포는 바꿀 수 없어요." }, { status: 409 });
        case "managed":
            return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
        case "view-only":
            return viewOnlyResponse("이 배포를 바꿀");
        case "environment_missing":
            return Response.json({ error: "환경이 없어요." }, { status: 404 });
        case "environment_archived":
            return Response.json({ error: "보관한 환경은 선택할 수 없어요." }, { status: 409 });
        default:
            return Response.json(updated);
    }
});
