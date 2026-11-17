import type { ToggleItem, ToggleKind, ToggleStore } from "@os-playground/agents";

import type { Database } from "./postgres-db";

/**
 * Postgres DB 의 자리마다 끈 커넥터 · 스킬(`os.turned_off`, `20261111003000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 끄는지는 커널이 정한다.
 * ⚠ 줄은 (조직, 자리, 종류, 번호)마다 하나다. 자리는 도메인의 `toggleSeatKey` 가 지은 문자열이다. 다시 끄면 기본 키에 걸려 한 줄이고(`on conflict do nothing`)
 *    처음 끈 때가 남는다. 켜면 줄을 삭제한다.
 */
interface ToggleRow
{
    kind: ToggleKind;
    item_id: string;
}

export const postgresToggles = ({ rows }: Database): ToggleStore => ({
    setToggle: async (tenantId, seat, item, on, now) =>
    {
        await (on
            ? rows("delete from os.turned_off where tenant_id = $1 and seat = $2 and kind = $3 and item_id = $4", [tenantId, seat, item.kind, item.id])
            : rows("insert into os.turned_off (tenant_id, seat, kind, item_id, created_at) values ($1, $2, $3, $4, $5) on conflict do nothing", [tenantId, seat, item.kind, item.id, now]));
    },
    listTurnedOff: async (tenantId, seat) =>
        (await rows<ToggleRow>("select kind, item_id from os.turned_off where tenant_id = $1 and seat = $2 order by kind collate \"C\", item_id collate \"C\"", [tenantId, seat]))
            .map((row): ToggleItem => ({ kind: row.kind, id: row.item_id })),
});
