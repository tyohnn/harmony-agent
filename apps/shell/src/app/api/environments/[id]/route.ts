import { connection } from "next/server";

import { decodeEnvironmentDraft } from "@os-playground/agents";
import { deleteEnvironment, environmentDeployments, getEnvironment, updateEnvironment } from "@os-playground/kernel";

import { environmentWritten } from "../../_lib/environments";
import { asPerson } from "../../_lib/kernel";

/**
 * 환경 하나. 읽기(이 환경을 가리키는 고용한 에이전트와 함께) · 고치기 · 삭제.
 *
 * ⚠ **주인만 읽고 고치고 삭제한다**(2026-11-19, 환경은 사람의 것). 남의 환경은 조직 소유자에게도 없는 환경이라 404 다.
 *
 * ⚠ 환경에는 버전이 없어서 고치면 그 자리에서 바뀐다. 이 환경으로 떠 있는 컴퓨터는 옛 설정이 되고 고용한 에이전트 화면이 알린다.
 * ⚠ 보관한 환경은 고치지 못해 409 다. 가리키는 고용한 에이전트나 세션이 있는 환경과 기본 환경은 삭제하지 못해 409 다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const environment = await getEnvironment((await params).id, kernel);

    if (environment === undefined)
    {
        return Response.json({ error: "환경이 없어요." }, { status: 404 });
    }

    const deployments = (await environmentDeployments(environment, kernel)).map(({ id, name, agentId, status }) => ({ id, name, agentId, status }));

    return Response.json({ environment, deployments });
});

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const draft = decodeEnvironmentDraft(await request.json().catch(() => null));

    if (draft === undefined)
    {
        return Response.json({ error: "환경을 저장하지 못했어요. 이름과 설정을 다시 확인해 주세요." }, { status: 400 });
    }

    const written = await updateEnvironment((await params).id, draft, kernel);

    if (written === undefined)
    {
        return Response.json({ error: "환경이 없어요." }, { status: 404 });
    }

    if (written === "archived")
    {
        return Response.json({ error: "보관한 환경은 고칠 수 없어요." }, { status: 409 });
    }

    return environmentWritten(written, 200);
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    switch (await deleteEnvironment((await params).id, kernel))
    {
        case "deleted":
            return Response.json({ deleted: true });
        case "in_use":
            return Response.json({ error: "이 환경을 쓰는 고용한 에이전트나 세션이 있어 삭제할 수 없어요. 보관은 할 수 있어요." }, { status: 409 });
        case "default":
            return Response.json({ error: "기본 환경은 삭제할 수 없어요." }, { status: 409 });
        case undefined:
            return Response.json({ error: "환경이 없어요." }, { status: 404 });
    }
});
