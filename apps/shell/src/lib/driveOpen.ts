/**
 * 파일 칸에서 연 파일은 주소에 둔다(`?file=<경로>`, 공유받은 파일이면 `&from=<주인 공간>`, 지난 판이면 `&version=<번호>`).
 * 서버가 그 주소로 파일과 내력을 읽어 넘기고(`.claude/rules/data-fetching.md`), 뒤로 가기 · 링크 공유가 연 파일을 그대로 되살린다.
 *
 * ⚠ 주소의 다른 값(`?thread=` 등)은 건드리지 않는다. 파일을 닫으면 이 셋만 걷는다.
 */
export interface OpenedFile
{
    readonly path: string;
    /** 공유받은 파일이면 주인 공간(`spaceParam` 의 모양) */
    readonly from?: string;
    /** 지난 판을 볼 때의 판 번호 */
    readonly version?: number;
}

type Params = { readonly get: (name: string) => string | null };

const FILE = "file";
const FROM = "from";
const VERSION = "version";

/** 주소에서 연 파일을 읽는다. 경로가 없으면 연 파일이 없다. 판 번호가 1 이상의 정수가 아니면 지금 판이다 */
export const openedFrom = (params: Params): OpenedFile | undefined =>
{
    const path = params.get(FILE);
    const from = params.get(FROM);
    const version = Number(params.get(VERSION));

    if (path === null || path === "")
    {
        return undefined;
    }

    return {
        path,
        ...(from === null || from === "" ? {} : { from }),
        ...(Number.isInteger(version) && version >= 1 ? { version } : {}),
    };
};

/** 서버 컴포넌트의 `searchParams` 를 같은 모양으로 읽는다. 값이 여럿이면 처음 것이다 */
export const paramsOf = (search: Readonly<Record<string, string | ReadonlyArray<string> | undefined>>): Params => ({
    get: (name) =>
    {
        const value = search[name];

        return value === undefined ? null : typeof value === "string" ? value : (value[0] ?? null);
    },
});

/** 지금 주소의 쿼리에 연 파일을 적은 새 쿼리(`?` 포함, 비면 빈 글). `undefined` 면 연 파일을 걷는다 */
export const withOpened = (current: string, opened: OpenedFile | undefined): string =>
{
    const next = new URLSearchParams(current);

    next.delete(FILE);
    next.delete(FROM);
    next.delete(VERSION);

    if (opened !== undefined)
    {
        next.set(FILE, opened.path);

        if (opened.from !== undefined)
        {
            next.set(FROM, opened.from);
        }

        if (opened.version !== undefined)
        {
            next.set(VERSION, String(opened.version));
        }
    }

    const text = next.toString();

    return text === "" ? "" : `?${text}`;
};

/**
 * 주소의 연 파일을 그 공간의 목록과 맞춘다. 공유받은 파일(`from`)은 목록에 그 주인 공간 · 경로의 「공유받은 파일」 줄이 있을 때만 주인 공간으로 연다.
 * 맞는 줄이 없으면 연 파일이 없다.
 *
 * ⚠ 주소만 보고 다른 공간의 파일을 이 공간의 파일처럼 열지 않는다. 읽고 쓰는 권한은 창구가 판정하지만, 사람이 어느 공간에 쓰는지 잘못 알 수 있다(보안 리뷰).
 */
export const listedOpened = (opened: OpenedFile | undefined, entries: ReadonlyArray<{ readonly path: string; readonly shared?: { readonly space: string } }>): OpenedFile | undefined =>
    opened?.from === undefined || entries.some((entry) => entry.shared?.space === opened.from && entry.path === opened.path) ? opened : undefined;
