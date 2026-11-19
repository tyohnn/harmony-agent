import { connection } from "next/server";
import { Option, Schema } from "effect";

import { computerView, controlsDeployment, ownEnvironment, isManagedDeployment, restartComputer, type ComputerView, type KernelConfig } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../../_lib/kernel";
import { viewOnlyResponse } from "../../../_lib/viewOnly";

/**
 * 고용한 에이전트의 컴퓨터. 고용한 에이전트가 지금 가리키는 환경, 컴퓨터가 어느 설정으로 떴는지, 그 둘이 맞는지(`drift`)와 바뀐 자리를 준다. `POST` 의
 * `restart` 는 지금 환경의 설정으로 다시 띄운다.
 *
 * ⚠ 고용한 에이전트가 다른 환경으로 옮겨 간 뒤(`moved`)에는 컴퓨터가 뜬 환경의 이름(`bootedFrom`)을 함께 준다. 삭제한 환경 · 남의 환경이면 싣지 않는다.
 * ⚠ 환경은 사람의 것이라 환경의 주인이 아니면 환경의 이름과 `drift` 만 준다(`kind: "others"`, 보안 리뷰 2026-11-19). 설정 · 컴퓨터 · 메타데이터 ·
 *    비밀의 이름은 싣지 않는다.
 * ⚠ 다시 띄우기는 그 고용한 에이전트에 적힌 환경의 주인만 한다(커널의 `restartComputer`, 보안 리뷰 2026-11-19). 다른 사람이면 403 · `reason: "view-only"` 다.
 * ⚠ 보관한 고용한 에이전트와 하모니는 다시 띄우지 않아 409 다(하모니의 컴퓨터는 운영이 맡는다, 2026-11-19).
 * ⚠ 하모니의 컴퓨터를 읽으면 없는 고용한 에이전트와 같은 404 다(2026-11-19). 바꾸기의 409 는 그대로 둔다.
 */
type Params = { params: Promise<{ id: string }> };

const Action = Schema.Struct({ action: Schema.Literal("restart") });

const withOrigin = async (view: ComputerView, kernel: KernelConfig): Promise<ComputerView & { readonly bootedFrom?: string }> =>
{
    const origin = view.kind === "full" && view.drift === "moved" && view.computer !== undefined ? await ownEnvironment(view.computer.environmentId, kernel) : undefined;

    return origin === undefined ? view : { ...view, bootedFrom: origin.name };
};

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const id = (await params).id;
    const view = await isManagedDeployment(id, kernel) ? undefined : await computerView(id, kernel);

    return view === undefined ? Response.json({ error: "고용한 에이전트가 없어요." }, { status: 404 }) : Response.json(await withOrigin(view, kernel));
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Action)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "할 일을 선택해 주세요." }, { status: 400 });
    }

    if (await isManagedDeployment(id, kernel))
    {
        return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
    }

    // ⚠ 다른 사람이 만든 프로젝트를 맡은 고용한 에이전트는 만든 사람만 움직인다(2026-11-18). 커널도 같은 판정을 다시 건다
    if (!await controlsDeployment(id, kernel))
    {
        return viewOnlyResponse("컴퓨터를 다시 띄울");
    }

    const restarted = await restartComputer(id, kernel);

    switch (restarted)
    {
        case "missing":
            return Response.json({ error: "배포된 에이전트가 없어요." }, { status: 404 });
        case "archived":
            return Response.json({ error: "보관한 배포된 에이전트의 컴퓨터는 다시 띄울 수 없어요." }, { status: 409 });
        case "view-only":
            return Response.json({ error: "환경을 만든 사람만 컴퓨터를 다시 띄울 수 있어요.", reason: "view-only" }, { status: 403 });
    }

    const view = await computerView(id, kernel);

    return view === undefined ? Response.json({ error: "고용한 에이전트가 없어요." }, { status: 404 }) : Response.json(await withOrigin(view, kernel));
});
