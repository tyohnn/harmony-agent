import { stopTask } from "@os-playground/kernel";

/** 백그라운드 작업 하나를 멈춘다. 도는 차례가 없거나 그 작업을 모르면 404 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string; taskId: string }> }): Promise<Response>
{
    const { id, taskId } = await params;

    return await stopTask(id, taskId) ? new Response(null, { status: 204 }) : Response.json({ error: "멈출 작업이 없어요." }, { status: 404 });
}
