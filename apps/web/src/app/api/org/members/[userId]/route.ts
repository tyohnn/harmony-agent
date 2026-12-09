import { Option, Schema } from "effect";

import { changeMember, type MemberChangeResult } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 구성원 하나의 역할 바꾸기(`PATCH`)와 제거(`DELETE`, 12c). 소유자만 하고(403), 마지막 소유자는 빼거나 내리지 못한다(409).
 * 남은 프로젝트를 만든 사람도 빼지 못한다(409, 2026-11-18). 만든 사람은 조직을 떠나지 못한다.
 *
 * ⚠ 뺀 사람은 다음 요청부터 관문이 그 조직에 들이지 않는다. 세션 쿠키는 건드리지 않는다.
 */
const Body = Schema.Struct({ role: Schema.Literals(["owner", "member"]) });

type Params = { params: Promise<{ userId: string }> };

const STATUS = { "not-owner": 403, "not-member": 404, "last-owner": 409, "project-maker": 409 } as const;

const answer = (result: MemberChangeResult): Response => (result.kind === "changed" ? Response.json({ ok: true }) : Response.json({ error: result.error }, { status: STATUS[result.reason] }));

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "역할을 선택해 주세요." }, { status: 400 });
    }

    return answer(await changeMember(kernel, (await params).userId, { kind: "role", role: body.value.role }));
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
    answer(await changeMember(kernel, (await params).userId, { kind: "remove" })));
