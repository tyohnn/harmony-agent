import { Option, Schema } from "effect";

import { setHookTarget } from "@os-playground/kernel";

/**
 * 배포 하나를 고친다. 지금은 웹훅이 오면 새 세션을 열지(`new_session`), 마지막 세션에 이어 말할지(`latest_session`)만 바꾼다.
 *
 * ⚠ 보관한 배포는 바꾸지 못해 409 다.
 */
const Patch = Schema.Struct({ hookTarget: Schema.Literals(["new_session", "latest_session"]) });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const body = Schema.decodeUnknownOption(Patch)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "웹훅이 오면 할 일을 골라 주세요." }, { status: 400 });
    }

    const updated = await setHookTarget((await params).id, body.value.hookTarget);

    if (updated === undefined)
    {
        return Response.json({ error: "배포가 없어요." }, { status: 404 });
    }

    return updated === "archived" ? Response.json({ error: "보관한 배포는 바꿀 수 없어요." }, { status: 409 }) : Response.json(updated);
}
