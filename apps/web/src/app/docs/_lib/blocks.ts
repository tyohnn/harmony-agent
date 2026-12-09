/**
 * 문서의 마크다운이 쓰는 두 가지 확장 문법을 읽는다. 둘 다 GitHub 에서 열어도 깨지지 않는 모양이다.
 *
 * - 안내 상자: 인용의 첫 줄을 `[!NOTE]` · `[!TIP]` · `[!IMPORTANT]` · `[!WARNING]` 으로 시작한다(GitHub 의 alert 문법).
 * - 카드 묶음: 언어가 `cards` 인 펜스 코드에 한 줄에 카드 하나를 `제목 | 설명 | 주소` 로 적는다.
 */
export type CalloutKind = "note" | "tip" | "important" | "warning";

export const CALLOUT_TITLES: Readonly<Record<CalloutKind, string>> = {
    note: "참고",
    tip: "도움말",
    important: "중요",
    warning: "주의",
};

const CALLOUT_MARK = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING)\]\s*/i;

/** 인용의 첫 글이 안내 상자의 표시로 시작하면 그 갈래와 표시를 걷은 나머지 글을 준다 */
export const calloutOf = (text: string): { readonly kind: CalloutKind; readonly rest: string } | undefined =>
{
    const match = CALLOUT_MARK.exec(text);

    if (match === null)
    {
        return undefined;
    }

    const kind = (match[1] ?? "").toLowerCase();

    return isCalloutKind(kind) ? { kind, rest: text.slice(match[0].length) } : undefined;
};

const isCalloutKind = (value: string): value is CalloutKind =>
    value === "note" || value === "tip" || value === "important" || value === "warning";

export type DocCard = {
    readonly title: string;
    readonly description: string;
    readonly href: string;
};

/** `cards` 펜스의 줄을 카드로 읽는다. 칸이 셋이 아닌 줄과 빈 줄은 건너뛴다 */
export const cardsOf = (source: string): ReadonlyArray<DocCard> =>
    source
        .split("\n")
        .map((line) => line.split("|").map((cell) => cell.trim()))
        .filter((cells) => cells.length === 3 && cells.every((cell) => cell !== ""))
        .map(([title = "", description = "", href = ""]) => ({ title, description, href }));

/** 주소가 이 사이트 안(`/` 로 시작하고 `//` 가 아니다)인지. 안이면 같은 탭에서 옮겨 가고 밖이면 새 탭으로 연다 */
export const isInternalHref = (href: string): boolean => href.startsWith("/") && !href.startsWith("//");
