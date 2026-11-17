/** 테이프 · 시나리오가 함께 쓰는 JSON 읽기. 도메인이라 런타임 의존 없이 둔다 */
export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const parse = (text: string): unknown =>
{
    try
    {
        return JSON.parse(text);
    }
    catch
    {
        return undefined;
    }
};

/** 칸의 차례와 상관없는 JSON 텍스트 */
export const canonical = (value: unknown): string =>
{
    if (Array.isArray(value))
    {
        return `[${value.map(canonical).join(",")}]`;
    }

    if (isRecord(value))
    {
        return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
    }

    return JSON.stringify(value);
};
