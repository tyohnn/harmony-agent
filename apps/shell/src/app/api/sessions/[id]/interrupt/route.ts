import { interruptSession } from "@os-playground/kernel";

/** 도는 차례를 멈춘다. 도는 차례가 없으면 409 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    return await interruptSession((await params).id) ? new Response(null, { status: 204 }) : Response.json({ error: "도는 차례가 없어요." }, { status: 409 });
}
