import { tellCoordinator } from "@os-playground/kernel";

import { readMessage, toOutgoing } from "@/lib/messageBody";

/** 코디네이터에게 말한다. 그 말로 프로젝트의 스레드가 하나 열리고, 스레드 번호를 돌려준다 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const body = await readMessage(request);

    if (body === undefined)
    {
        return Response.json({ error: "보낼 말을 적어 주세요." }, { status: 400 });
    }

    const threadId = await tellCoordinator((await params).id, toOutgoing(body));

    return threadId === undefined ? Response.json({ error: "프로젝트가 없어요." }, { status: 404 }) : Response.json({ threadId }, { status: 201 });
}
