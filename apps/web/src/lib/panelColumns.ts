/** 한 열에 설 사이드 패널의 수. 넘치면 다음 열로 간다 */
export const PANEL_ROWS = 2;

/** 연 사이드 패널을 한 열에 둘씩 채우고 셋째부터 다음 열로 넘긴다(넷이면 2×2) */
export function columnsOf<T>(panels: ReadonlyArray<T>): ReadonlyArray<ReadonlyArray<T>>
{
    const columns: Array<ReadonlyArray<T>> = [];

    for (let at = 0; at < panels.length; at += PANEL_ROWS)
    {
        columns.push(panels.slice(at, at + PANEL_ROWS));
    }

    return columns;
}
