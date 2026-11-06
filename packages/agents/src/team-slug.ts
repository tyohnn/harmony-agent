/**
 * 팀의 슬러그. 조직 안에서 팀 하나를 가리키는 짧은 이름이고, 메모리 도구의 경로(`/memories/team/<슬러그>`)가 쓴다(2026-11-06).
 *
 * ⚠ **한글은 로마자로 바꾸지 않고 그대로 둔다.** 메모리 경로를 읽는 것은 사람이 아니라 모델이고, 모델은 한글 경로를 그대로 읽고 쓴다. 로마자 표기는
 *    한 이름에 여러 표기가 있어(기획 → gihoek · gihweok) 에이전트가 경로를 짐작하지 못하고, 브리핑의 팀 이름과 경로가 달라 보인다.
 *    로마자는 소문자로 바꾸고, 띄어쓰기는 하이픈으로, 경로에 쓰지 못할 기호(빗금 · 점 · 괄호 …)는 걷는다.
 * ⚠ **슬러그는 팀을 만들 때 한 번 짓고 바꾸지 않는다.** 이름을 바꿔도 그대로다. 에이전트가 적어 둔 경로가 이름을 바꿀 때마다 깨지면 안 된다.
 * ⚠ 이름이 같은 팀이 겹치면 `-2` 부터 비어 있는 첫 번호를 붙인다. 겹치는지는 장부가 조직 안에서 본다(Postgres 는 `(tenant_id, slug)` 의 유일 제약).
 */
export const SLUG_LIMIT = 40;

/** 이름에서 고른 것이 비면 쓰는 슬러그 */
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

/** 이미 쓴 슬러그를 피해 새 팀의 슬러그를 고른다 */
export const pickSlug = (name: string, taken: Iterable<string>): string =>
{
    const base = slugBase(name);
    const used = new Set(taken);

    if (!used.has(base))
    {
        return base;
    }

    for (let suffix = 2; ; suffix += 1)
    {
        const candidate = `${base}-${suffix}`;

        if (!used.has(candidate))
        {
            return candidate;
        }
    }
};

/**
 * 슬러그가 없는 옛 팀에 슬러그를 짓는다. 파일 장부가 슬러그 전에 적은 줄을 열 때 쓴다. 조직마다 만든 차례로 짓고, 이미 슬러그가 있는 팀은 그대로 둔다.
 * Postgres 는 같은 일을 마이그레이션(`20261106004000_team_slug.sql`)이 한다.
 */
export const withSlugs = <T extends { readonly tenantId: string; readonly name: string; readonly createdAt: string; readonly slug?: string }>(
    rows: Readonly<Record<string, T>>,
): Record<string, T & { readonly slug: string }> =>
{
    const taken = new Map<string, Set<string>>();
    const takenIn = (tenantId: string): Set<string> =>
    {
        const found = taken.get(tenantId) ?? new Set<string>();

        taken.set(tenantId, found);

        return found;
    };

    for (const row of Object.values(rows))
    {
        if (row.slug !== undefined)
        {
            takenIn(row.tenantId).add(row.slug);
        }
    }

    const ordered = Object.entries(rows).sort(([, left], [, right]) => left.createdAt.localeCompare(right.createdAt));

    return Object.fromEntries(ordered.map(([key, row]) =>
    {
        if (row.slug !== undefined)
        {
            return [key, { ...row, slug: row.slug }];
        }

        const used = takenIn(row.tenantId);
        const slug = pickSlug(row.name, used);

        used.add(slug);

        return [key, { ...row, slug }];
    }));
};
