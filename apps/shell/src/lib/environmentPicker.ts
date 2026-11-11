/**
 * 환경 고르개(`components/environments/EnvironmentPicker`)의 순수 규칙. 환경은 표로 모아 보지 않고 고르개에서 고른다(2026-11-11).
 */
interface PickableRow
{
    readonly id: string;
    readonly isDefault: boolean;
    readonly archivedAt?: string;
}

/** 고르개의 맨 끝 「새 환경 추가」 줄의 값. 고르면 값을 바꾸지 않고 새 환경 대화 상자를 연다 */
export const NEW_ENVIRONMENT = "__new-environment__";

/**
 * 고르개에 서는 환경. 보관한 환경은 새로 고르지 못하므로 빠지지만, 지금 골라 둔 환경은 보관했어도 남는다(이미 쓰는 배포는 그 환경 그대로 돈다).
 * 받은 차례(만든 차례)를 그대로 둔다.
 */
export const pickableEnvironments = <Row extends PickableRow>(rows: ReadonlyArray<Row>, current: string): ReadonlyArray<Row> =>
    rows.filter((row) => row.archivedAt === undefined || row.id === current);

/**
 * 값이 비었을 때 고르개가 골라 둘 환경. 기본 환경, 기본 환경이 없거나 보관됐으면 보관하지 않은 첫 환경이다. 고를 환경이 없으면 `undefined` 다.
 * 값이 있으면 건드리지 않는다(`undefined`). 배포가 가리키는 환경을 고르개가 몰래 바꾸지 않는다.
 */
export const initialEnvironment = (rows: ReadonlyArray<PickableRow>, current: string): string | undefined =>
{
    if (current !== "")
    {
        return undefined;
    }

    const usable = pickableEnvironments(rows, "");

    return (usable.find((row) => row.isDefault) ?? usable[0])?.id;
};

/**
 * 고르개의 한 줄과 골라 둔 칸에 서는 이름. 보관한 환경은 「(보관됨)」, 기본 환경은 「(기본)」을 붙인다. 기본 환경의 이름이 이미 「기본」이면
 * 같은 말을 두 번 세우지 않는다.
 */
export const environmentLabel = (row: { readonly name: string; readonly isDefault: boolean; readonly archivedAt?: string }): string =>
    row.archivedAt !== undefined ? `${row.name} (보관됨)` : row.isDefault && row.name !== "기본" ? `${row.name} (기본)` : row.name;
