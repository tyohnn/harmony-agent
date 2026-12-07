import { removeFromProject } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";
import { viewOnlyResponse } from "../../../../_lib/viewOnly";

/**
 * 프로젝트에 더한 에이전트를 뺀다(2026-11-18). 그 에이전트의 트리거 줄도 함께 빠진다.
 *
 * ⚠ 없거나 볼 수 없는 프로젝트는 404, 코디네이터(하모니)는 빼지 못해 409, 고칠 수 없는 사람은 403 · `reason: "view-only"`(만든 사람만 다룬다) 다.
 */
type Params = { params: Promise<{ id: string; instanceId: string }> };

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, instanceId } = await params;
    const project = await removeFromProject(id, { type: "instance", instanceId }, kernel);

    if (project === "coordinator")
    {
        return Response.json({ error: "하모니는 이 프로젝트의 코디네이터라 뺄 수 없어요." }, { status: 409 });
    }

    if (project === "view-only")
    {
        return viewOnlyResponse("에이전트를 뺄");
    }

    return project === undefined ? Response.json({ error: "프로젝트가 없어요." }, { status: 404 }) : Response.json(project);
});
