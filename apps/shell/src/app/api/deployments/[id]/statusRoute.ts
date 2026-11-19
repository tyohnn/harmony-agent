import type { StatusAction } from "@os-playground/agents";
import { setDeploymentStatus } from "@os-playground/kernel";

import { archiveRefusal, MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../_lib/kernel";
import { viewOnlyResponse } from "../../_lib/viewOnly";

/**
 * 고용한 에이전트의 상태를 바꾸는 창구(`pause` · `unpause` · `archive`)가 함께 쓰는 처리. Managed Agents 의
 * `POST /v1/deployments/{id}/pause` · `unpause` · `archive` 를 따른다.
 *
 * ⚠ 보관한 고용한 에이전트와 하모니는 바꾸지 못해 409 다(하모니는 운영이 관리하고 고용한 에이전트로 보이지 않는다, 2026-11-08 · 2026-11-19). 다른 사람이 만든 프로젝트를 맡은 고용한 에이전트는 403 `view-only` 다(2026-11-18). 일시 중지해도 「지금 실행」은 되고, 스케줄러와 웹훅만 실행하지 않는다.
 * ⚠ 팀 코디네이터 · 프로젝트의 코디네이터인 고용한 에이전트를 보관하면 409 와 맡은 채널(`channels`)을 돌려준다. 글은 먼저 코디네이터를 바꾸라고 안내한다(2026-11-06).
 */
export const statusRoute = (action: StatusAction) => asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const updated = await setDeploymentStatus((await params).id, action, kernel);

    if (updated === undefined)
    {
        return Response.json({ error: "고용한 에이전트가 없어요." }, { status: 404 });
    }

    if (updated === "archived")
    {
        return Response.json({ error: "보관한 고용한 에이전트는 바꿀 수 없어요." }, { status: 409 });
    }

    if (updated === "managed")
    {
        return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
    }

    if (updated === "view-only")
    {
        return viewOnlyResponse("이 고용한 에이전트를 바꿀");
    }

    return "kind" in updated ? Response.json({ error: archiveRefusal(updated.channels, updated.hidden), channels: updated.channels, hidden: updated.hidden }, { status: 409 }) : Response.json(updated);
});
