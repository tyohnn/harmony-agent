import type { ToggleItem } from "./toggle";

/**
 * Store 포트 가운데 자리마다 끈 커넥터(앱)와 스킬(2026-11-11, 세 층 가운데 「켜기」). `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ **끈 것만 적는다.** 줄은 (조직, 자리, 종류, 번호)마다 하나이고, 다시 켜면 그 줄을 삭제한다. 적은 적 없는 것은 켜진 것이다.
 * ⚠ 자리는 도메인의 `toggleSeatKey` 가 지은 키다(`dm:<고용한 에이전트>:<사람>` · `team:<팀>` · `project:<프로젝트>`). DB 는 키의 뜻을 모른다.
 * ⚠ DB 는 적고 읽기만 한다. 설치한 앱 · 있는 스킬인지, 누가 바꾸는지와 어느 턴에 거는지는 커널이 정한다(`toggles.ts`).
 * ⚠ 자리와 번호는 외래 키가 아니다. 앱을 삭제하거나 스킬을 보관해도 줄은 남고, 같은 번호로 다시 서면 꺼진 채로 선다.
 */
export interface StoredToggle extends ToggleItem
{
    readonly tenantId: string;
    readonly seat: string;
    readonly createdAt: string;
}

export interface ToggleStore
{
    /** 그 자리에서 하나를 켜거나 끈다. 끄면 줄을 적고(이미 있으면 처음 적은 때가 남는다) 켜면 줄을 삭제한다 */
    setToggle(tenantId: string, seat: string, item: ToggleItem, on: boolean, now: string): Promise<void>;
    /** 그 자리에서 끈 것. 종류 · 번호의 턴이다 */
    listTurnedOff(tenantId: string, seat: string): Promise<ReadonlyArray<ToggleItem>>;
}
