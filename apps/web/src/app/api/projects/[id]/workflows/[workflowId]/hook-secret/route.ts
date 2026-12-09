import { Option, Schema } from "effect";

import { projectWorkflowHookSecret } from "@os-playground/kernel";

import { asPerson } from "../../../../../_lib/kernel";
import { viewOnlyResponse } from "../../../../../_lib/viewOnly";

/**
 * 워크플로 웹훅의 서명 비밀(2026-11-27). 없으면 이때 만들고, `rotate` 면 새로 만들어 앞의 것을 버린다. 프로젝트를 만든 사람만 읽는다.
 *
 * ⚠ 비밀은 이 창구로만 나간다. 에이전트의 도구(`workflow.webhook`)는 주소만 준다. 세션 기록과 채널에 비밀이 남지 않게 한다(`projectWorkflowHookSecret`).
 * ⚠ 없거나 볼 수 없는 워크플로는 404, `webhook()` 이 없는 워크플로는 409, 만든 사람이 아니면 403 · `reason: "view-only"` 다.
 */
type Params = { params: Promise<{ id: string; workflowId: string }> };

const Body = Schema.Struct({ rotate: Schema.optionalKey(Schema.Boolean) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));
    const { id, workflowId } = await params;
    const secret = await projectWorkflowHookSecret(id, workflowId, { rotate: Option.isSome(body) && body.value.rotate === true }, kernel);

    switch (secret)
    {
        case "missing":
            return Response.json({ error: "워크플로를 찾지 못했어요." }, { status: 404 });
        case "no_hook":
            return Response.json({ error: "이 워크플로에는 웹훅이 없어요. 코드에 webhook() 트리거를 더해 다시 올려 주세요." }, { status: 409 });
        case "view-only":
            return viewOnlyResponse("웹훅 비밀을 볼");
        default:
            return Response.json(secret);
    }
});
