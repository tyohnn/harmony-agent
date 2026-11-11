import type { ToggleItem, ToggleKind, ToggleStore } from "@os-playground/agents";

import type { Database } from "./postgres-db";

/**
 * Postgres 장부의 끈 커넥터 · 스킬(`os.turned_off`, `20261111002000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 끄는지는 커널이 정한다.
 * ⚠ 다시 끄면 기본 키에 걸려 한 줄이고(`on conflict do nothing`) 처음 끈 때가 남는다. 켜면 줄을 지운다.
 * ⚠ 사람의 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 그런 사람은 줄이 있을 수 없으므로 적지 않고 빈 목록으로 답한다.
 */
interface ToggleRow
{
    kind: ToggleKind;
    item_id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const postgresToggles = ({ rows }: Database): ToggleStore => ({
    setToggle: async (tenantId, userId, item, on, now) =>
    {
        if (!UUID.test(userId))
        {
            return;
        }

        await (on
            ? rows("delete from os.turned_off where tenant_id = $1 and user_id = $2 and kind = $3 and item_id = $4", [tenantId, userId, item.kind, item.id])
            : rows("insert into os.turned_off (tenant_id, user_id, kind, item_id, created_at) values ($1, $2, $3, $4, $5) on conflict do nothing", [tenantId, userId, item.kind, item.id, now]));
    },
    listTurnedOff: async (tenantId, userId) =>
        (UUID.test(userId)
            ? await rows<ToggleRow>("select kind, item_id from os.turned_off where tenant_id = $1 and user_id = $2 order by kind collate \"C\", item_id collate \"C\"", [tenantId, userId])
            : []).map((row): ToggleItem => ({ kind: row.kind, id: row.item_id })),
});
