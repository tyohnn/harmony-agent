import { connection } from "next/server";
import { Option, Schema } from "effect";

import { AgentConfig, partsIssue } from "@os-playground/agents";
import { agentVersions, controlsAgent, getAgent, listAgentInstances, updateAgent } from "@os-playground/kernel";

import { partsIssueText } from "@/lib/definitionParts";
import { MANAGED_DEPLOYMENT, MANAGED_MARK } from "@/lib/deployments";

import { asPerson } from "../../_lib/kernel";
import { OTHERS_PROJECT_AGENT } from "../../_lib/viewOnly";

/**
 * 에이전트 정의 하나. 지금 설정 · 버전의 내력 · 고용한 인스턴스를 함께 준다. 고치면 새 버전이 선다.
 *
 * ⚠ 고칠 때 `version` 을 주면 지금 버전과 다를 때 409 로 거절한다(누가 먼저 고쳤다). 바뀐 것이 없으면 지금 버전을 그대로 준다.
 * ⚠ 하모니의 에이전트 정의는 409, 관리 표시(`metadata` 의 `os.managed`)를 붙이면 400 이다(2026-11-08).
 * ⚠ 규칙의 상한 · 에이전트 정의의 트리거(cron · 시간대 · 보낼 메시지 · 앱 이벤트의 앱과 이름)가 맞지 않으면 400 이다(도메인의 `partsIssue`, 2026-11-18).
 * ⚠ 다른 사람이 만든 프로젝트의 코디네이터가 쓰는 정의는 그 사람만 고친다. 고치면 403 `view-only` 이고, 읽기는 `editable: false` 를 실어 화면이 칸을 끈다
 *   (커널의 `controlsAgent`, 보안 리뷰 2026-11-18).
 */
type Params = { params: Promise<{ id: string }> };

const Patch = Schema.Struct({ config: AgentConfig, version: Schema.optionalKey(Schema.Number) });

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const agent = await getAgent(id, kernel);

    if (agent === undefined)
    {
        return Response.json({ error: "에이전트 정의가 없어요." }, { status: 404 });
    }

    const [versions, instances, editable] = await Promise.all([agentVersions(id, kernel), listAgentInstances(kernel, id), controlsAgent(id, kernel)]);

    return Response.json({ agent, versions, instances, editable });
});

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Patch)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.config.name.trim() === "")
    {
        return Response.json({ error: "에이전트 정의의 형식이 맞지 않아요." }, { status: 400 });
    }

    const issue = partsIssue(body.value.config);

    if (issue !== undefined)
    {
        return Response.json({ error: partsIssueText(issue) }, { status: 400 });
    }

    const updated = await updateAgent((await params).id, { ...body.value.config, name: body.value.config.name.trim() }, body.value.version, kernel);

    if (updated === "managed")
    {
        return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
    }

    if (updated === "forged")
    {
        return Response.json({ error: MANAGED_MARK }, { status: 400 });
    }

    if (updated === "conflict")
    {
        return Response.json({ error: "그사이 다른 곳에서 고쳤어요. 새로 읽고 다시 고쳐 주세요." }, { status: 409 });
    }

    if (updated === "view-only")
    {
        return Response.json({ error: OTHERS_PROJECT_AGENT("고칠"), reason: "view-only" }, { status: 403 });
    }

    if (updated === "archived")
    {
        return Response.json({ error: "보관한 에이전트는 고칠 수 없어요.", archived: true }, { status: 409 });
    }

    return updated === undefined ? Response.json({ error: "에이전트 정의가 없어요." }, { status: 404 }) : Response.json(updated);
});
