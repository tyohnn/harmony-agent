/**
 * 서버가 뜰 때 조직마다 맞출 것이 남았는지 한 번에 읽는 재료(2026-11-24). 커널의 `ensureHarmonyAndDefaultProjects` 가 이것으로 이미 맞춘 조직을 건너뛴다.
 * 맞출지는 도메인의 `upkeepDue` 가 정하고, DB 는 사실만 싣는다.
 *
 * ⚠ 하모니는 운영이 관리하는 표시(`harmony.ts` 의 `MANAGED_KEY` = `HARMONY`)를 단 보관하지 않은 에이전트 정의 가운데 먼저 만든 것이고, 그 정의의 보관하지 않은
 *    내부 줄 가운데 먼저 고용한 것이다. 커널의 `harmonyOf` 와 같은 차례다.
 */
export interface TenantUpkeep
{
    readonly tenantId: string;
    /** 하모니의 지금 지침과 내부 줄. 정의나 보관하지 않은 내부 줄이 없으면 `undefined` 다 */
    readonly harmony?: { readonly instanceId: string; readonly system: string };
    /** 코디네이터가 그 하모니의 내부 줄이 아닌 프로젝트의 수. 하모니가 없으면 프로젝트 모두다 */
    readonly strayProjects: number;
    /** 기본 프로젝트가 덜 선 구성원(뺀 사람은 빼고). 기본 프로젝트가 없거나, 그 사람이 초대되지 않았거나, 그 프로젝트의 공간이 없는 사람이다. 번호 차례다 */
    readonly unsettledMembers: ReadonlyArray<string>;
}

/** Store 포트 가운데 서버가 뜰 때의 맞추기. 조직을 가리지 않는 읽기라 사람 없이 실행되는 길만 쓴다 */
export interface UpkeepStore
{
    /** 조직 모두의 맞출 재료. 조직 번호 차례다. 조직이 몇이든 DB 를 한 번 오간다 */
    listTenantUpkeep(): Promise<ReadonlyArray<TenantUpkeep>>;
}
