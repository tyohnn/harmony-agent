import { sendNow, unqueue } from "@os-playground/kernel";

/** 대기열의 말 하나. POST 는 「지금 보내기」(도는 차례를 멈추고 바로 보낸다), DELETE 는 대기열에서 빼기다 */
type Params = { params: Promise<{ id: string; queueId: string }> };

export async function POST(_request: Request, { params }: Params): Promise<Response>
{
    const { id, queueId } = await params;

    return await sendNow(id, queueId) ? new Response(null, { status: 204 }) : Response.json({ error: "대기열에 그 말이 없어요." }, { status: 404 });
}

export async function DELETE(_request: Request, { params }: Params): Promise<Response>
{
    const { id, queueId } = await params;

    return unqueue(id, queueId) ? new Response(null, { status: 204 }) : Response.json({ error: "대기열에 그 말이 없어요." }, { status: 404 });
}
