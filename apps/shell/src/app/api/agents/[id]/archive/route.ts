import { archiveAgent } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../../_lib/kernel";
import { OTHERS_PROJECT_AGENT } from "../../../_lib/viewOnly";

/**
 * 에이전트 정의를 보관한다. 보관한 에이전트는 읽기만 하고 새 배포된 에이전트 · 새 세션을 받지 않는다. 이미 보관했으면 그대로 돌려준다.
 * 하모니의 에이전트 정의는 보관하지 못해 409 다(2026-11-08). 다른 사람이 만든 프로젝트의 코디네이터가 쓰는 에이전트 정의는 그 사람만 보관해 403 `view-only` 다
 * (보관하면 그 프로젝트가 멈춘다, 보안 리뷰 2026-11-18).
 */
type Params = { params: Promise<{ id: string }> };

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const archived = await archiveAgent((await params).id, kernel);

    if (archived === "managed")
    {
        return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
    }

    if (archived === "view-only")
    {
        return Response.json({ error: OTHERS_PROJECT_AGENT("보관할"), reason: "view-only" }, { status: 403 });
    }

    return archived === undefined ? Response.json({ error: "에이전트 정의가 없어요." }, { status: 404 }) : Response.json(archived);
});
