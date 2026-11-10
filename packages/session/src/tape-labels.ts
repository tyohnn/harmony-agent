/**
 * 테이프의 답에 박힌 장부 번호를 이름표로 바꾸고 되돌린다(2026-11-10, `docs/decisions/2026-11-09-녹취는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-돌린다.md`
 * 「다시 정한 것: 장부 번호는 이름표로」). 모델은 도구 결과에서 읽은 팀 · 공간의 번호를 도구 입력에 싣는데, 재생하는 장부의 번호는 다르다.
 */

/** 장부 번호(UUID). 팀 · 프로젝트 · 공간 · 세션의 번호가 이 모양이다 */
export const LEDGER_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/** 짝짓기의 마지막 말에서 장부 번호 대신 쓰는 자리표시 */
export const ID_MARK = "{{id}}";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const parse = (text: string): unknown =>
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

/** 이름표로 쓸 수 있는 이름. 자리표시와 JSON 글을 깨는 글자가 없어야 한다 */
const labelable = (name: string): boolean => name.trim() !== "" && name.length <= 80 && !/["\\{}\n]/.test(name);

/** 요청 안의 글 모두. 도구 결과의 글은 JSON 글 안에 다시 JSON 이라 한 겹 더 연다 */
const stringsOf = (value: unknown): ReadonlyArray<string> =>
    typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(stringsOf) : isRecord(value) ? Object.values(value).flatMap(stringsOf) : [];

/** 객체 하나에서 이름(`name` · `title`)과 같은 객체의 장부 번호를 짝짓는다 */
const namedIds = (value: unknown): ReadonlyArray<readonly [string, string]> =>
{
    if (Array.isArray(value))
    {
        return value.flatMap(namedIds);
    }

    if (!isRecord(value))
    {
        return [];
    }

    const name = typeof value.name === "string" ? value.name : typeof value.title === "string" ? value.title : undefined;
    const own = name === undefined || !labelable(name)
        ? []
        : Object.values(value).flatMap((field) => (typeof field === "string" ? [...field.matchAll(LEDGER_ID)].map((match): readonly [string, string] => [match[0], name]) : []));

    return [...own, ...Object.values(value).flatMap(namedIds)];
};

/**
 * 요청에 나온 장부 번호마다의 이름표(2026-11-10). 도구 결과의 같은 객체에 이름이 있으면 그 이름이고, 이름이 없거나 같은 이름이 두 번호에 붙으면
 * 요청에 처음 나온 차례(`#1`)다. 뜰 때와 재생할 때 같은 함수로 셈해, 번호는 달라도 이름표가 같으면 같은 자리다
 */
export const idLabels = (requestText: string): ReadonlyMap<string, string> =>
{
    const order = [...new Set([...requestText.matchAll(LEDGER_ID)].map((match) => match[0]))];
    const pairs = stringsOf(parse(requestText)).flatMap((text) => namedIds(parse(text)));
    const names = new Map<string, Set<string>>();
    const owners = new Map<string, Set<string>>();

    for (const [id, name] of pairs)
    {
        names.set(id, (names.get(id) ?? new Set()).add(name));
        owners.set(name, (owners.get(name) ?? new Set()).add(id));
    }

    return new Map(order.map((id, at): readonly [string, string] =>
    {
        const named = [...(names.get(id) ?? [])];
        const name = named.length === 1 ? named[0] : undefined;

        return [id, name !== undefined && owners.get(name)?.size === 1 ? name : `#${at + 1}`];
    }));
};

/** 뜰 때: 답에 박힌 장부 번호를 요청의 이름표(`{{id:마케팅}}`)로 바꾼다. 요청에 없던 번호는 그대로 둔다 */
export const labelIds = (body: string, labels: ReadonlyMap<string, string>): string =>
    body.replace(LEDGER_ID, (id) =>
    {
        const label = labels.get(id);

        return label === undefined ? id : `{{id:${label}}}`;
    });

/** 재생할 때: 이름표를 지금 요청에서 같은 이름표가 붙은 번호로 되돌린다. 없으면 자리표시를 그대로 두어 도구가 없는 자리로 거절하게 한다 */
export const unlabelIds = (body: string, labels: ReadonlyMap<string, string>): string =>
{
    const ids = new Map([...labels].map(([id, label]) => [label, id]));

    return body.replace(/\{\{id:([^{}"\\\n]+)\}\}/g, (mark, label: string) => ids.get(label) ?? mark);
};
