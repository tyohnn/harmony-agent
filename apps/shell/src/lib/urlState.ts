/**
 * 화면의 탭과 다이얼로그를 주소에 둔다(`?tab=` · `?details=` 등, 2026-11-12). 서버가 주소를 읽어 연 탭 · 다이얼로그의 값만 읽고(`.claude/rules/data-fetching.md`),
 * 뒤로 가기 · 링크 공유가 연 탭 · 다이얼로그를 되살린다. 연 파일(`lib/driveOpen.ts`)과 같은 방식이다.
 *
 * ⚠ 선택할 수 있는 값만 받는다. 모르는 값이나 빈 값이면 기본값이다.
 * ⚠ 바꾸는 값 말고는 주소의 다른 값을 건드리지 않는다. 기본값으로 바꾸면 그 이름을 빼서 주소를 짧게 둔다.
 */
export type Params = { readonly get: (name: string) => string | null };

/** 서버 컴포넌트의 `searchParams` 를 같은 모양으로 읽는다. 값이 여럿이면 처음 것이다 */
export const paramsOf = (search: Readonly<Record<string, string | ReadonlyArray<string> | undefined>>): Params => ({
    get: (name) =>
    {
        const value = search[name];

        return value === undefined ? null : typeof value === "string" ? value : (value[0] ?? null);
    },
});

/** 주소의 값 하나를 선택할 수 있는 것 가운데서 읽는다. 없거나 모르는 값이면 `fallback` 이다 */
export const choiceFrom = <T extends string>(params: Params, name: string, choices: ReadonlyArray<T>, fallback: T): T =>
{
    const value = params.get(name);

    return choices.find((choice) => choice === value) ?? fallback;
};

/** 지금 주소의 쿼리에 바꿀 값들을 적은 새 쿼리(`?` 포함, 비면 빈 문자열). 값이 `undefined` 면 그 이름을 뺀다 */
export const withParams = (current: string, changes: Readonly<Record<string, string | undefined>>): string =>
{
    const next = new URLSearchParams(current);

    for (const [name, value] of Object.entries(changes))
    {
        if (value === undefined)
        {
            next.delete(name);
        }
        else
        {
            next.set(name, value);
        }
    }

    const text = next.toString();

    return text === "" ? "" : `?${text}`;
};
