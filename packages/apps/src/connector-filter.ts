/**
 * 커넥터 탐색의 필터(실물 Claude 의 커넥터 탐색 필터 메뉴). 맨 위 「모든 카테고리」, 하위 메뉴 넷(주제 · 부서 · 산업 · 일상생활), 한 개만 고르는 「유형」이다.
 * 표와 판정만 둔다. 순수 함수이고 `effect` 밖의 것에 기대지 않는다.
 *
 * ⚠ 항목 이름과 차례는 실물 화면에서 옮겼다. 「일상생활」 목록은 실물 화면이 잘려 있어 보인 데까지만 옮겼고 더 있을 수 있다(끝 미확인).
 * ⚠ **개수는 실물의 숫자를 베끼지 않고 우리 카탈로그에서 센다**(`connectorCounts`).
 */
export const CONNECTOR_GROUPS = [
    {
        key: "topic",
        label: "주제",
        items: [
            "강좌 및 레슨", "건강 및 운동 데이터", "경제", "과학", "노트 및 메모리", "논문 및 아티클", "데이터베이스", "도서", "디자인 및 미디어", "레시피 및 식사",
            "로그 및 오류", "문제 및 퍼즐", "법률", "서버 및 클라우드", "수학", "언어", "여행", "연락처 및 리드", "웹사이트", "음악 및 팟캐스트", "의학", "이메일 및 메시지",
            "이벤트 및 티켓", "자동화 및 워크플로우", "재무", "정치 및 정부", "종속성 및 패키지", "참고 문서", "철학 및 종교", "컴퓨팅(취미)", "코드", "티켓 및 작업", "파일 및 문서",
        ],
    },
    {
        key: "department",
        label: "부서",
        items: ["고객 지원", "데이터", "디자인", "마케팅", "법무", "엔지니어링", "영업", "운영", "재무", "제품", "HR", "IT 및 보안"],
    },
    {
        key: "industry",
        label: "산업",
        items: [
            "건설", "교육", "금융 서비스", "미디어 및 엔터테인먼트", "법무", "보험", "부동산", "비영리", "소매 및 이커머스", "소프트웨어 및 SaaS", "에너지", "에이전시 및 인력 서비스",
            "여행 및 숙박", "연구 및 학술", "운송 및 물류", "이벤트", "정부", "제조", "통신", "피트니스 및 웰니스", "헬스케어 및 생명과학",
        ],
    },
    {
        key: "life",
        label: "일상생활",
        items: [
            "가족 및 관계", "건강", "게임", "글쓰기", "금융 및 개인 재무", "뉴스", "도서 및 독서", "미술 및 공예", "뷰티 및 그루밍", "소셜 미디어", "쇼핑", "스포츠", "신앙", "여행", "연구",
            "영화 및 TV", "음식", "음악", "이벤트 및 외출", "일과 커리어(개인)", "자동차", "자원봉사 및 기부", "지도 및 대중교통", "집", "피트니스", "학습",
        ],
    },
] as const;

export type ConnectorGroupKey = (typeof CONNECTOR_GROUPS)[number]["key"];

export const CONNECTOR_TYPES = [
    { key: "all", label: "전체" },
    { key: "trending", label: "인기 급상승" },
    { key: "new", label: "신규" },
    { key: "verified", label: "검증됨" },
    { key: "community", label: "커뮤니티" },
    { key: "custom", label: "사용자 지정" },
    { key: "in-chat", label: "채팅 내 UI" },
    { key: "desktop", label: "데스크톱 확장 프로그램" },
] as const;

export type ConnectorTypeKey = (typeof CONNECTOR_TYPES)[number]["key"];

/** 고른 필터. 항목은 그룹과 함께 서고(`group` · `tag` 는 둘 다 있거나 둘 다 없다), 유형을 적지 않으면 전체다 */
export interface ConnectorFilter
{
    readonly group?: ConnectorGroupKey;
    readonly tag?: string;
    readonly type?: ConnectorTypeKey;
}

/** 필터가 보는 한 줄. 커넥터의 `category` · `owner.kind` · `status` 만 쓴다 */
export interface FilterableConnector
{
    readonly category?: string | undefined;
    readonly owner: { readonly kind: "platform" | "publisher" };
    readonly status: "registered" | "verified" | "broken";
}

/** 그룹의 항목들. 표의 차례다 */
export const tagsOfGroup = (group: ConnectorGroupKey): ReadonlyArray<string> => CONNECTOR_GROUPS.find((each) => each.key === group)?.items ?? [];

const isGroupKey = (value: string | undefined): value is ConnectorGroupKey => CONNECTOR_GROUPS.some((group) => group.key === value);

/**
 * 카탈로그의 자유 텍스트 `category`(「문서」 「개발」 …)를 표의 항목에 잇는 별칭 표. 카탈로그는 운영이 쓴 한 단어라 실물의 분류 체계와 이름이 다르다.
 * 그룹마다 이어지는 항목이 없으면 적지 않는다. 표 밖의 `category` 는 어느 항목에도 이어지지 않는다.
 */
const ALIASES: Readonly<Record<string, Readonly<Partial<Record<ConnectorGroupKey, ReadonlyArray<string>>>>>> = {
    문서: { topic: ["노트 및 메모리", "파일 및 문서", "참고 문서"] },
    개발: { topic: ["코드", "서버 및 클라우드"], department: ["엔지니어링"], industry: ["소프트웨어 및 SaaS"] },
    "업무 관리": { topic: ["티켓 및 작업", "자동화 및 워크플로우"], department: ["운영", "제품"] },
    결제: { topic: ["재무"], department: ["재무"], industry: ["금융 서비스"] },
};

/** 한 줄의 `category` 가 그룹에서 이어지는 항목들 */
export const categoryAliases = (category: string | undefined, group: ConnectorGroupKey): ReadonlyArray<string> =>
    (category === undefined ? undefined : ALIASES[category]?.[group]) ?? [];

/**
 * 유형에 맞는지.
 * - 검증됨 = 운영이 등록한 커넥터(`owner.kind === "platform"`). 운영 카탈로그는 줄마다 문서에서 확인한 것만 담기 때문이다.
 * - 사용자 지정 = 내 조직이 등록한 커넥터(`owner.kind === "publisher"`).
 * - 인기 급상승 · 신규 · 커뮤니티 · 채팅 내 UI · 데스크톱 확장 프로그램은 우리 데이터에 근거가 없다(사용량 추이 · 등록일 · 공개 심사 · 위젯 · 확장 표식이 없다).
 *   근거 없이 짐작해 채우지 않고 개수 0, 고르면 빈 결과로 둔다.
 */
const matchesType = (row: FilterableConnector, type: ConnectorTypeKey): boolean =>
{
    switch (type)
    {
        case "all":
            return true;
        case "verified":
            return row.owner.kind === "platform";
        case "custom":
            return row.owner.kind === "publisher";
        case "trending":
        case "new":
        case "community":
        case "in-chat":
        case "desktop":
            return false;
    }
};

const matchesTag = (row: FilterableConnector, group: ConnectorGroupKey | undefined, tag: string | undefined): boolean =>
    group === undefined || tag === undefined || categoryAliases(row.category, group).includes(tag);

export const matchesConnectorFilter = (row: FilterableConnector, filter: ConnectorFilter): boolean =>
    matchesType(row, filter.type ?? "all") && matchesTag(row, filter.group, filter.tag);

/** 필터 메뉴가 항목 옆에 보이는 개수 */
export interface ConnectorCounts
{
    /** 모든 카테고리: 유형만 걸었을 때의 줄 수 */
    readonly all: number;
    /** 유형마다: 지금 고른 항목 안의 줄 수 */
    readonly types: Readonly<Record<ConnectorTypeKey, number>>;
    /** 그룹의 항목마다: 지금 고른 유형 안의 줄 수. 이어진 줄이 없는 항목은 없다(0) */
    readonly tags: (group: ConnectorGroupKey) => ReadonlyMap<string, number>;
}

export const connectorCounts = (rows: ReadonlyArray<FilterableConnector>, filter: ConnectorFilter): ConnectorCounts =>
{
    const inType = rows.filter((row) => matchesType(row, filter.type ?? "all"));
    const inTag = rows.filter((row) => matchesTag(row, filter.group, filter.tag));

    return {
        all: inType.length,
        types: Object.fromEntries(CONNECTOR_TYPES.map((type) => [type.key, inTag.filter((row) => matchesType(row, type.key)).length])) as Record<ConnectorTypeKey, number>,
        tags: (group) =>
        {
            const counts = new Map<string, number>();

            for (const row of inType)
            {
                for (const tag of categoryAliases(row.category, group))
                {
                    counts.set(tag, (counts.get(tag) ?? 0) + 1);
                }
            }

            return counts;
        },
    };
};

/** 주소의 값(`cgroup` · `ctag` · `ctype`)에서 필터를 읽는다. 표 안의 값만 받고 모르는 값은 버린다. 전체 유형은 적지 않은 것과 같다 */
export const readConnectorFilter = (search: { readonly cgroup?: string | undefined; readonly ctag?: string | undefined; readonly ctype?: string | undefined }): ConnectorFilter =>
{
    const group = isGroupKey(search.cgroup) ? search.cgroup : undefined;
    const tag = group !== undefined && search.ctag !== undefined && (tagsOfGroup(group) as ReadonlyArray<string>).includes(search.ctag) ? search.ctag : undefined;
    const type = CONNECTOR_TYPES.find((each) => each.key === search.ctype && each.key !== "all")?.key;

    return {
        ...(group !== undefined && tag !== undefined ? { group, tag } : {}),
        ...(type === undefined ? {} : { type }),
    };
};
