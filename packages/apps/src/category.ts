/**
 * 스토어의 카테고리(2026-11-10). 실물 Claude 의 Skills 탐색이 쓰는 고정 표다. 앱 패키지의 `category`(텍스트 하나, 쉼표로 이을 수 있음)나
 * `categories`(배열)에서 표 안의 값만 읽는다. 한 앱은 네 개까지 단다.
 *
 * ⚠ 표 밖의 값은 버린다. 개발자가 새 이름을 지을 수 없게 해 필터가 항상 같은 목록을 보이게 한다.
 * ⚠ 옛 버전에는 `categories` 가 없고 `category` 문자열만 있다. 읽을 때 두 칸을 함께 본다(`readCategories`). DB 를 고치지 않는다.
 */
export const STORE_CATEGORIES = [
    "가족 및 관계", "개인 재정", "건강 및 피트니스", "게임", "고객 지원", "교육", "글쓰기", "금융 서비스", "노트 및 메모리", "데이터",
    "데이터베이스", "도서", "디자인", "디자인 및 미디어", "로그 및 오류", "마케팅", "미디어 및 엔터테인먼트", "법무", "비영리", "서버 및 클라우드",
    "소매 및 이커머스", "쇼핑", "스포츠", "신앙", "엔지니어링", "여행", "여행 및 숙박", "참고 문서", "코드", "학습", "웹사이트",
] as const;

export const CATEGORY_LIMIT = 4;

const KNOWN: ReadonlySet<string> = new Set(STORE_CATEGORIES);

/** 텍스트 · 쉼표로 이은 텍스트 · 배열을 표 안의 값 목록으로 읽는다. 같은 값은 한 번, 네 개까지 */
export const categoriesOf = (raw: unknown): ReadonlyArray<string> =>
{
    const parts = typeof raw === "string" ? raw.split(",") : Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];

    return [...new Set(parts.map((part) => part.trim()).filter((part) => KNOWN.has(part)))].slice(0, CATEGORY_LIMIT);
};

/** 읽어 둔 패키지에서 카테고리를 꺼낸다. `categories` 가 있으면 그것, 없으면(옛 버전) `category` 문자열에서 읽는다 */
export const readCategories = (read: { readonly categories?: ReadonlyArray<string> | undefined; readonly category?: string | undefined }): ReadonlyArray<string> =>
    read.categories !== undefined ? categoriesOf(read.categories) : categoriesOf(read.category);

/** 줄의 칩: 첫 카테고리와 나머지 수(「디자인」 「+3」). 카테고리가 없으면 칩도 없다 */
export const categoryChip = (categories: ReadonlyArray<string>): { readonly first: string; readonly more: number } | undefined =>
{
    const [first] = categories;

    return first === undefined ? undefined : { first, more: categories.length - 1 };
};
