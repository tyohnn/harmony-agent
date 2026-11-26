/** ctx 호출의 입력과 결과로 오가는 값. 기록에 남고 다시 돌릴 때 그대로 돌아오므로 JSON 으로 적을 수 있어야 한다 */
export type Json = null | boolean | number | string | ReadonlyArray<Json> | { readonly [key: string]: Json };

/** 키 차례에 상관없이 같은 값이면 같은 글이 되는 JSON. 다시 돌릴 때 호출이 기록과 같은지 이것으로 견준다 */
export const canonicalJson = (value: Json): string =>
{
    if (value === null || typeof value !== "object")
    {
        return JSON.stringify(value);
    }

    if (Array.isArray(value))
    {
        return `[${value.map((item: Json) => canonicalJson(item)).join(",")}]`;
    }

    const record = value as { readonly [key: string]: Json };
    const keys = Object.keys(record).sort();

    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key] ?? null)}`).join(",")}}`;
};

/** 밖에서 온 값이 JSON 인지 본다. 함수 · undefined · 순환 · NaN · Infinity 는 JSON 이 아니다 */
export const isJson = (value: unknown, seen: Set<object> = new Set()): value is Json =>
{
    if (value === null || typeof value === "string" || typeof value === "boolean")
    {
        return true;
    }

    if (typeof value === "number")
    {
        return Number.isFinite(value);
    }

    if (typeof value !== "object" || seen.has(value))
    {
        return false;
    }

    seen.add(value);
    const ok = Array.isArray(value)
        ? value.every((item) => isJson(item, seen))
        : Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every((item) => isJson(item, seen));
    seen.delete(value);

    return ok;
};
