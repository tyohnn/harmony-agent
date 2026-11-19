import { connection } from "next/server";
import { Option, Schema } from "effect";

import { computerView, controlsDeployment, getEnvironment, getAgentInstance, startComputer, type ComputerView, type KernelConfig } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";
import { viewOnlyResponse } from "../../../_lib/viewOnly";

/**
 * 배포된 에이전트의 컴퓨터. 배포된 에이전트가 지금 가리키는 환경, 컴퓨터가 어느 설정으로 떴는지, 그 둘이 맞는지(`drift`)와 바뀐 자리를 준다. `POST` 의
 * `restart` 는 지금 환경의 설정으로 다시 띄운다.
 *
 * ⚠ 배포된 에이전트가 다른 환경으로 옮겨 간 뒤(`moved`)에는 컴퓨터가 뜬 환경의 이름(`bootedFrom`)을 함께 준다. 삭제한 환경이면 싣지 않는다.
 * ⚠ 보관한 배포된 에이전트는 다시 띄우지 않아 409 다.
 */
type Params = { params: Promise<{ id: string }> };

const Action = Schema.Struct({ action: Schema.Literal("restart") });

const withOrigin = async (view: ComputerView, kernel: KernelConfig): Promise<ComputerView & { readonly bootedFrom?: string }> =>
{
    const origin = view.drift === "moved" && view.computer !== undefined ? await getEnvironment(view.computer.environmentId, kernel) : undefined;

    return origin === undefined ? view : { ...view, bootedFrom: origin.name };
};

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const view = await computerView((await params).id, kernel);

    return view === undefined ? Response.json({ error: "배포된 에이전트가 없어요." }, { status: 404 }) : Response.json(await withOrigin(view, kernel));
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Action)(await request.json().catch(() => null));
    const deployment = await getAgentInstance(id, kernel);

    if (Option.isNone(body))
    {
        return Response.json({ error: "할 일을 선택해 주세요." }, { status: 400 });
    }

    if (deployment === undefined)
    {
        return Response.json({ error: "배포된 에이전트가 없어요." }, { status: 404 });
    }

    if (deployment.status === "archived")
    {
        return Response.json({ error: "보관한 배포된 에이전트의 컴퓨터는 다시 띄울 수 없어요." }, { status: 409 });
    }

    // ⚠ 다른 사람이 만든 프로젝트를 맡은 배포는 만든 사람만 움직인다(2026-11-18)
    if (!await controlsDeployment(id, kernel))
    {
        return viewOnlyResponse("컴퓨터를 다시 띄울");
    }

    await startComputer(id, kernel, { fresh: true });

    const view = await computerView(id, kernel);

    return view === undefined ? Response.json({ error: "배포된 에이전트가 없어요." }, { status: 404 }) : Response.json(await withOrigin(view, kernel));
});
