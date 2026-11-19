import { connection } from "next/server";
import { Option, Schema } from "effect";

import { PLAN_STATUSES } from "@os-playground/agents";
import { changePlan, channelPlan, type PlanChangeResult } from "@os-playground/kernel";

import { channelScopeOf } from "../../../../_lib/channels";
import { asPerson } from "../../../../_lib/kernel";

/**
 * 채널의 계획(2026-11-06). 채널 화면의 「계획」 탭이 읽고 고친다. 읽기는 호출한 사람이 고칠 수 있는지(`editable`)를 함께 준다.
 *
 * | 메서드 | 몸 | 하는 일 |
 * |---|---|---|
 * | GET | | 계획과 `editable` |
 * | POST | `{ title }` | 맨 뒤에 작업을 더한다 |
 * | PATCH | `{ id, title?, status? }` | 작업을 고친다 |
 * | DELETE | `{ id }` | 작업을 삭제한다 |
 *
 * ⚠ 없거나 볼 수 없는 채널 · 그 채널에 없는 작업은 404, 그 채널에 쓸 수 없는 사람은 403 · `reason: "not-member"`(다른 사람이 만든 프로젝트의 채널이면 `reason: "view-only"`, 2026-11-18), 빈 제목 · 긴 제목은 400 이다.
 */
type Params = { params: Promise<{ kind: string; id: string }> };

const Add = Schema.Struct({ title: Schema.String });
const Update = Schema.Struct({ id: Schema.String, title: Schema.optionalKey(Schema.String), status: Schema.optionalKey(Schema.Literals(PLAN_STATUSES)) });
const Remove = Schema.Struct({ id: Schema.String });

const MISSING = { error: "채널이나 작업이 없어요." };

const answer = (changed: PlanChangeResult): Response =>
{
    switch (changed.kind)
    {
        case "saved":
            return Response.json({ items: changed.items, editable: true });
        case "missing":
            return Response.json(MISSING, { status: 404 });
        case "not-member":
            return Response.json({ error: "채널의 멤버만 계획을 고칠 수 있어요.", reason: "not-member" }, { status: 403 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 계획을 고칠 수 있어요.", reason: "view-only" }, { status: 403 });
        case "bad-title":
            return Response.json({ error: "작업은 200자 안의 글로 적어 주세요." }, { status: 400 });
        case "full":
            return Response.json({ error: `한 채널의 계획에는 작업을 ${changed.limit}개까지 둘 수 있어요.` }, { status: 400 });
    }
};

const bodyOf = async <A>(schema: Schema.Codec<A, unknown>, request: Request): Promise<A | undefined> =>
    Option.getOrUndefined(Schema.decodeUnknownOption(schema)(await request.json().catch(() => null)));

const badBody = (): Response => Response.json({ error: "요청 본문의 형식이 맞지 않아요." }, { status: 400 });

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { kind, id } = await params;
    const scope = channelScopeOf(kind, id);
    const view = scope === undefined ? undefined : await channelPlan(scope, kernel);

    return view === undefined ? Response.json(MISSING, { status: 404 }) : Response.json(view);
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { kind, id } = await params;
    const scope = channelScopeOf(kind, id);
    const body = await bodyOf(Add, request);

    if (body === undefined)
    {
        return badBody();
    }

    return answer(scope === undefined ? { kind: "missing" } : await changePlan(scope, { kind: "add", title: body.title }, kernel));
});

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { kind, id } = await params;
    const scope = channelScopeOf(kind, id);
    const body = await bodyOf(Update, request);

    if (body === undefined)
    {
        return badBody();
    }

    return answer(scope === undefined ? { kind: "missing" } : await changePlan(scope, { kind: "update", ...body }, kernel));
});

export const DELETE = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { kind, id } = await params;
    const scope = channelScopeOf(kind, id);
    const body = await bodyOf(Remove, request);

    if (body === undefined)
    {
        return badBody();
    }

    return answer(scope === undefined ? { kind: "missing" } : await changePlan(scope, { kind: "remove", id: body.id }, kernel));
});
