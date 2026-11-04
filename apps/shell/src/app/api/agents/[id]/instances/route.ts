import { Option, Schema } from "effect";

import { hire } from "@os-playground/kernel";

/** 고용한다. 정의 하나로 인스턴스를 세우고, 그 인스턴스의 홈 폴더와 메모리 저장소를 새로 만든다 */
const Body = Schema.Struct({ name: Schema.String });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.name.trim() === "")
    {
        return Response.json({ error: "인스턴스의 이름을 적어 주세요." }, { status: 400 });
    }

    const instance = await hire((await params).id, body.value.name);

    return instance === undefined ? Response.json({ error: "정의가 없어요." }, { status: 404 }) : Response.json(instance, { status: 201 });
}
