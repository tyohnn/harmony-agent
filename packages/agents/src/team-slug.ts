/**
 * 팀의 슬러그. 조직 안에서 팀 하나를 가리키는 짧은 이름이고, 메모리 도구의 경로(`/memories/team/<슬러그>`)가 쓴다(2026-11-06).
 *
 * ⚠ **한글은 로마자로 바꾸지 않고 그대로 둔다.** 메모리 경로를 읽는 것은 사람이 아니라 모델이고, 모델은 한글 경로를 그대로 읽고 쓴다. 로마자 표기는
 *    한 이름에 여러 표기가 있어(기획 → gihoek · gihweok) 에이전트가 경로를 짐작하지 못하고, 브리핑의 팀 이름과 경로가 달라 보인다.
 *    로마자는 소문자로 바꾸고, 띄어쓰기는 하이픈으로, 경로에 쓰지 못할 기호(빗금 · 점 · 괄호 …)는 없앤다.
 * ⚠ **슬러그는 팀을 만들 때 한 번 짓고 바꾸지 않는다.** 이름을 바꿔도 그대로다. 에이전트가 적어 둔 경로가 이름을 바꿀 때마다 깨지면 안 된다.
 * ⚠ **슬러그는 항상 팀 번호의 앞 여섯 자를 붙인다**(`마케팅-3f9a1c`). 이름이 같은 팀이 둘이어도 겹치지 않는다. 처음에는 겹칠 때만 `-2` 를 붙였지만,
 *    그러면 구성원이 같은 이름의 팀을 만들어 돌려받은 슬러그를 보고, 자기에게 보이지 않는 비공개 팀이 있는지 알아낼 수 있다(Vercel 보안 리뷰 2026-11-06). 슬러그가 다른 팀을
 *    보지 않고 정해져야 그 경로가 막힌다.
 * ⚠ 번호의 앞 여섯 자까지 같은 팀이 이미 있으면(드물다) DB 가 더 긴 꼬리로 다시 짓는다(`SLUG_TAILS`). Postgres 는 `(tenant_id, slug)` 유일 제약이 지킨다.
 */
export const SLUG_LIMIT = 40;

/** 이름에서 남는 글자가 없을 때 쓰는 슬러그 */
const FALLBACK = "팀";

/** 이름을 슬러그의 바탕으로 옮긴다. 글자 · 숫자만 남기고 그 사이는 하이픈 하나로 잇는다 */
export const slugBase = (name: string): string =>
{
    const words = name.normalize("NFC").toLowerCase().split(/\s+/)
        .map((word) => word.replace(/[^\p{L}\p{N}-]+/gu, ""))
        .filter((word) => word !== "");
    const joined = words.join("-").replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");

    return [...joined].slice(0, SLUG_LIMIT).join("").replace(/-+$/, "") || FALLBACK;
};

/** 꼬리의 길이. 앞의 것이 겹치면 다음 것으로 다시 짓는다. 마지막은 번호 전체라 겹치지 않는다 */
export const SLUG_TAILS: ReadonlyArray<number> = [6, 8, 12, 32];

/** 팀의 슬러그. 이름의 바탕에 팀 번호(하이픈을 뺀 것)의 앞 `tail` 자를 붙인다 */
export const teamSlug = (name: string, teamId: string, tail: number = SLUG_TAILS[0] ?? 6): string =>
{
    const suffix = teamId.toLowerCase().replace(/[^0-9a-z]/g, "").slice(0, tail);

    return suffix === "" ? slugBase(name) : `${slugBase(name)}-${suffix}`;
};

/** 이미 쓴 슬러그를 피해 그 팀의 슬러그를 선택한다. 꼬리를 늘려 가며 처음 비는 것이다 */
export const pickSlug = (name: string, teamId: string, taken: Iterable<string>): string =>
{
    const used = new Set(taken);

    return SLUG_TAILS.map((tail) => teamSlug(name, teamId, tail)).find((slug) => !used.has(slug)) ?? teamSlug(name, teamId, SLUG_TAILS.at(-1) ?? 32);
};

/**
 * 슬러그가 없는 옛 팀에 슬러그를 짓는다. 파일 DB 가 슬러그 전에 적은 줄을 열 때 쓴다. 팀 번호로 지으므로 열 때마다 같고, 이미 슬러그가 있는 팀은 그대로 둔다.
 * Postgres 는 같은 일을 마이그레이션(`20261106004000_team_slug.sql`)이 한다.
 */
export const withSlugs = <T extends { readonly id: string; readonly tenantId: string; readonly name: string; readonly slug?: string }>(
    rows: Readonly<Record<string, T>>,
): Record<string, T & { readonly slug: string }> =>
{
    const taken = new Set(Object.values(rows).flatMap((row) => (row.slug === undefined ? [] : [`${row.tenantId}/${row.slug}`])));

    return Object.fromEntries(Object.entries(rows).map(([key, row]) =>
    {
        if (row.slug !== undefined)
        {
            return [key, { ...row, slug: row.slug }];
        }

        const inTenant = [...taken].filter((each) => each.startsWith(`${row.tenantId}/`)).map((each) => each.slice(row.tenantId.length + 1));
        const slug = pickSlug(row.name, row.id, inTenant);

        taken.add(`${row.tenantId}/${slug}`);

        return [key, { ...row, slug }];
    }));
};
