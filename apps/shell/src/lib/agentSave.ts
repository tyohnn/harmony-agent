import { Option, Schema } from "effect";

/**
 * 에이전트를 고친 창구(`PATCH /api/agents/:id`)의 답을 화면이 선택하는 갈래로 읽는다.
 *
 * ⚠ 409 는 둘이다. 보관한 에이전트(몸에 `archived: true`)와 그사이 누가 먼저 고친 것(`conflict`)이다. 하모니의 에이전트 정의를 고치려는 409 도 `conflict` 로 읽는다.
 * ⚠ 상태 번호 0 은 창구를 호출하지 못한 것이다. 몸을 읽지 못한 성공은 `failed` 다.
 */
export type SaveResult = { readonly kind: "saved"; readonly version: number } | { readonly kind: "conflict" } | { readonly kind: "archived" } | { readonly kind: "failed" };

const Saved = Schema.Struct({ version: Schema.Number });

const Refusal = Schema.Struct({ archived: Schema.optionalKey(Schema.Boolean) });

export const saveResultOf = (status: number, body: unknown): SaveResult =>
{
    if (status === 409)
    {
        const refusal = Schema.decodeUnknownOption(Refusal)(body);

        return Option.isSome(refusal) && refusal.value.archived === true ? { kind: "archived" } : { kind: "conflict" };
    }

    if (status < 200 || status >= 300)
    {
        return { kind: "failed" };
    }

    const saved = Schema.decodeUnknownOption(Saved)(body);

    return Option.isSome(saved) ? { kind: "saved", version: saved.value.version } : { kind: "failed" };
};
