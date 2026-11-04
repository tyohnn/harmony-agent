import { runDeployment } from "@os-playground/kernel";

/** 배포를 지금 실행한다(Console 의 「지금 실행」, Managed Agents 의 `POST /v1/deployments/:id/run`). 초기 메시지로 세션을 연다 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const started = await runDeployment((await params).id);

    return started === undefined ? Response.json({ error: "배포가 없거나 초기 메시지가 없어요." }, { status: 409 }) : Response.json(started, { status: 201 });
}
