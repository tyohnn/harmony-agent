import type { StatusAction } from "@os-playground/agents";
import { setDeploymentStatus } from "@os-playground/kernel";

/**
 * 배포의 상태를 바꾸는 창구(`pause` · `unpause` · `archive`)가 함께 쓰는 처리. Managed Agents 의
 * `POST /v1/deployments/{id}/pause` · `unpause` · `archive` 를 따른다.
 *
 * ⚠ 보관한 배포는 바꾸지 못해 409 다. 일시 중지해도 「지금 실행」은 되고, 일정과 웹훅만 깨우지 않는다.
 */
export const statusRoute = (action: StatusAction) => async (_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> =>
{
    const updated = await setDeploymentStatus((await params).id, action);

    if (updated === undefined)
    {
        return Response.json({ error: "배포가 없어요." }, { status: 404 });
    }

    return updated === "archived" ? Response.json({ error: "보관한 배포는 바꿀 수 없어요." }, { status: 409 }) : Response.json(updated);
};
