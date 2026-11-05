import { readNotification } from "@os-playground/kernel";

/** 알림 하나를 읽음으로 적는다. 이미 읽었으면 처음 읽은 때를 둔다 */
export async function PATCH(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const notification = await readNotification((await params).id);

    return notification === undefined ? Response.json({ error: "알림이 없어요." }, { status: 404 }) : Response.json(notification);
}
