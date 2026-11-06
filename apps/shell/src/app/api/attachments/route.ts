import { connection } from "next/server";
import { Option, Schema } from "effect";

import { attach, attachable, attachAllowed, detach, listAttached, personOf } from "@os-playground/kernel";

import { itemKey, parseItem, parseTarget } from "@/lib/attachKeys";

import { asPerson } from "../_lib/kernel";
import { actorNames } from "../_lib/people";

/**
 * 붙이기(2026-11-06). 자리(`target=team:<번호>` · `project:<번호>` · `agent:<번호>`) 하나에 붙은 앱과 독립 스킬, 붙일 수 있는 것, 부른 사람이 붙이고 뗄 수 있는지를 준다.
 *
 * ⚠ 붙이기와 떼기는 사람만 한다. 판정은 커널의 `attach` · `detach` 가 하고, 이 창구는 받은 글을 읽어 넘기고 거절을 상태 번호로 돌려준다.
 * ⚠ 볼 수 없는 채널(비공개 팀 · 프로젝트)의 자리는 붙은 것을 싣지 않는다. 자리가 없으면 404 가 아니라 빈 목록이다(부재).
 */
const Item = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("app"), appId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("skill"), skillId: Schema.String }),
]);

const Target = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("team"), teamId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("project"), projectId: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("agent"), instanceId: Schema.String }),
]);

const Body = Schema.Struct({ target: Target, item: Item });

export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const target = parseTarget(new URL(request.url).searchParams.get("target"));

    if (target === undefined)
    {
        return Response.json({ error: "붙은 것을 볼 자리를 알려 주세요." }, { status: 400 });
    }

    const [rows, options, allowed, names] = await Promise.all([listAttached(kernel, { target }), attachable(kernel), attachAllowed(target, kernel), actorNames(kernel)]);

    return Response.json({
        canAttach: allowed,
        attached: rows.map((row) =>
        {
            const app = row.item.kind === "app" ? options.apps.find((each) => each.id === (row.item.kind === "app" ? row.item.appId : "")) : undefined;
            const skill = row.item.kind === "skill" ? options.skills.find((each) => each.id === (row.item.kind === "skill" ? row.item.skillId : "")) : undefined;

            return {
                key: itemKey(row.item),
                item: row.item,
                name: app?.name ?? skill?.name ?? "알 수 없는 항목",
                connector: app?.connector === true,
                ...(skill === undefined ? {} : { description: skill.description }),
                attachedAt: row.attachedAt,
                ...(row.attachedBy === undefined ? {} : { by: names.users[row.attachedBy] ?? "사람" }),
            };
        }),
        options,
        me: personOf(kernel)?.userId ?? "",
    });
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "붙일 자리와 붙일 것을 알려 주세요." }, { status: 400 });
    }

    const attached = await attach(body.value.target, body.value.item, kernel);

    return attached.ok ? Response.json(attached.attachment, { status: 201 }) : Response.json({ error: attached.reason }, { status: attached.status });
});

export const DELETE = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const params = new URL(request.url).searchParams;
    const target = parseTarget(params.get("target"));
    const item = parseItem(params.get("item"));

    if (target === undefined || item === undefined)
    {
        return Response.json({ error: "뗄 자리와 뗄 것을 알려 주세요." }, { status: 400 });
    }

    const removed = await detach(target, item, kernel);

    return removed.ok ? Response.json({ removed: removed.removed }) : Response.json({ error: removed.reason }, { status: removed.status });
});
