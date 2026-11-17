/**
 * 화면 안의 주소 이동을 셸의 기록에 비추는 규칙. 화면의 기록은 `window.openai` 흉내가 들고(`openaiShim.ts`), 셸은 화면이 앞으로 간 만큼 제
 * 기록에 항목을 더한다. 그러면 셸의 「뒤로」와 브라우저의 뒤로 · 앞으로가 같은 경로로 화면을 옮긴다.
 *
 * ⚠ 셸의 기록 항목에는 어느 화면의 몇 번째 깊이인지(`osWidget`)를 담는다. Next 의 라우터가 쓰는 칸은 그대로 둔다. 같은 주소의 항목이라
 *    라우터는 같은 화면을 다시 세운다.
 * ⚠ 화면이 스스로 뒤로 가면(깊이가 줄면) 셸의 기록도 그만큼 거슬러 둘이 어긋나지 않게 한다. 셸의 기록이 움직이면 그 항목의 깊이를 화면에 보낸다.
 */
export const HISTORY_KEY = "osWidget";

export type HistoryStep = { readonly kind: "push" } | { readonly kind: "go"; readonly delta: number } | { readonly kind: "none" };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 화면이 알린 깊이로 셸의 기록을 어떻게 맞출지. 앞으로 갔으면 항목을 더하고, 뒤로 갔으면 그만큼 거스른다 */
export const historyStep = (current: number, reported: number): HistoryStep =>
{
    if (reported > current)
    {
        return { kind: "push" };
    }

    return reported < current ? { kind: "go", delta: reported - current } : { kind: "none" };
};

/** 셸의 기록 항목에 담을 상태. 지금 상태(라우터의 칸)를 두고 화면과 깊이를 더한다 */
export const widgetEntry = (state: unknown, toolUseId: string, depth: number): Readonly<Record<string, unknown>> => ({ ...(isRecord(state) ? state : {}), [HISTORY_KEY]: { toolUseId, depth } });

/** 셸의 기록이 이 항목으로 왔을 때 그 화면이 설 깊이. 다른 화면의 항목이거나 표시가 없으면 처음(0)이다 */
export const targetDepth = (state: unknown, toolUseId: string): number =>
{
    const entry = isRecord(state) ? state[HISTORY_KEY] : undefined;

    return isRecord(entry) && entry.toolUseId === toolUseId && typeof entry.depth === "number" ? entry.depth : 0;
};
