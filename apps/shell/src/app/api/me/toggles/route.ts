import { connection } from "next/server";
import { Option, Schema } from "effect";

import { dmToggles, setDmToggle } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 입력칸 「+」 메뉴의 커넥터 · 스킬(2026-11-11). `GET ?instance=<배포>` 는 그 배포와의 DM 의 후보와 호출한 사람의 켜짐(주지 않으면 하모니와의 DM),
 * `PUT { instanceId, kind, id, on }` 은 호출한 사람이 그 배포와의 DM 에서 하나를 켜거나 끈다. 끈 것은 그 배포의 DM 과 그 DM 의 스레드에만 걸린다.
 *
 * ⚠ 호출한 사람이 DM 을 열 수 없는 배포(없는 배포 · 보관한 배포 · 남의 조직의 배포)는 404 다. 이 조직에 설치하지 않은 앱 · 없는 스킬을 켜고 끄려 하면 404 다.
 */
const Body = Schema.Struct({ instanceId: Schema.String, kind: Schema.Literals(["app", "skill"]), id: Schema.String, on: Schema.Boolean });

export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const instance = new URL(request.url).searchParams.get("instance");
    const found = await dmToggles(instance === null || instance === "" ? undefined : instance, kernel);

    return found === undefined ? Response.json({ error: "그 에이전트를 찾지 못했어요." }, { status: 404 }) : Response.json(found);
});

export const PUT = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "켜고 끌 커넥터나 스킬을 선택해 주세요." }, { status: 400 });
    }

    const { instanceId, kind, id, on } = body.value;

    return (await setDmToggle(instanceId, { kind, id }, on, kernel)) === "saved"
        ? Response.json({ instanceId, kind, id, on })
        : Response.json({ error: "그 커넥터나 스킬을 찾지 못했어요." }, { status: 404 });
});
