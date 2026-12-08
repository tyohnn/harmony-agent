/**
 * 개발자 문서의 차례. 사이드바 · 이전과 다음 · 검색이 모두 이 표를 따른다. 본문은 `apps/web/content/docs/<slug>.md` 이고
 * 첫 페이지(`introduction`)는 `/docs` 에 선다.
 *
 * ⚠ 페이지를 더하면 같은 이름의 `.md` 를 함께 더한다. 시험(`docs.test.ts`)이 둘이 맞는지 견준다.
 */
export type DocPage = {
    readonly slug: string;
    readonly title: string;
    readonly description: string;
};

export type DocGroup = {
    readonly title: string;
    readonly pages: ReadonlyArray<DocPage>;
};

export const DOC_GROUPS: ReadonlyArray<DocGroup> = [
    {
        title: "시작하기",
        pages: [
            { slug: "introduction", title: "소개", description: "Harmony의 세 제품과 이 문서를 읽는 법" },
            { slug: "quickstart", title: "빠른 시작", description: "저장소 셋을 로컬에서 띄우고 첫 테스트를 돌리는 법" },
            { slug: "architecture", title: "아키텍처", description: "층과 의존 방향, 서버와 샌드박스가 맡는 일" }, // ux-writing: 개발자 문서의 주제어라 그대로 둔다
        ],
    },
    {
        title: "핵심 개념",
        pages: [
            { slug: "concepts", title: "개념 지도", description: "자리 · 소유 · 앱 · 드라이브, 네 갈래로 읽는 Harmony OS의 말" },
            { slug: "organizations", title: "조직과 사람", description: "데이터의 경계와 볼 수 있는 사람" },
            { slug: "projects", title: "프로젝트와 채널", description: "일이 열리는 유일한 자리, 하모니와 스레드" },
            { slug: "board", title: "보드와 작업", description: "작업의 상태, 담당, 보고, 작업 감시자" },
            { slug: "sessions", title: "세션과 턴", description: "사람과 에이전트가 주고받는 한 줄기와 그 안의 한 번" }, // ux-writing: 개발자 문서의 주제어라 그대로 둔다
            { slug: "agents", title: "에이전트", description: "에이전트 정의, 고용한 에이전트, 공유와 마켓플레이스" },
            { slug: "apps", title: "앱과 커넥터", description: "앱의 설치 · 연결 · 켜기" },
            { slug: "permissions", title: "도구 권한", description: "조직 · 고용한 에이전트 · 세션의 세 겹" }, // ux-writing: 개발자 문서의 주제어라 그대로 둔다
            { slug: "computers", title: "환경과 컴퓨터", description: "자리마다 뜨는 샌드박스와 설정" },
            { slug: "drive", title: "드라이브와 메모리", description: "공간, 공유, memory 폴더" },
            { slug: "triggers", title: "트리거와 워크플로", description: "사람 없이 에이전트를 실행하는 길" }, // ux-writing: 개발자 문서의 주제어라 그대로 둔다
        ],
    },
    {
        title: "Higgs",
        pages: [
            { slug: "higgs", title: "Higgs 개요", description: "에이전트가 쓰는 공유 드라이브" },
            { slug: "higgs-commits", title: "commit과 합치기", description: "턴 하나가 commit 하나로 남는 과정과 형식별 합치기" },
            { slug: "higgs-proposals", title: "제안과 드라이브 규칙", description: "보호 경로, 변경 요청, 반영과 반려" },
            { slug: "higgs-in-harmony", title: "Harmony 안의 Higgs", description: "엔진을 WASM으로 묶어 프로젝트 공간에서 쓰는 법" },
        ],
    },
    {
        title: "Orbital",
        pages: [
            { slug: "orbital", title: "Orbital 개요", description: "개발 에이전트를 위한 배포 레이어" },
            { slug: "orbital-flow", title: "작업 · git · 승격", description: "에이전트의 코드가 운영에 오르기까지" },
            { slug: "orbital-manifest", title: "선언 파일과 권한 표", description: "orbital.toml과 db/access.toml" },
            { slug: "orbital-security", title: "지키는 규칙", description: "값 · 신원 · 열쇠 · 밖으로 나가는 요청" },
        ],
    },
    {
        title: "기여하기",
        pages: [
            { slug: "contributing", title: "개발 과정", description: "테스트 이름부터 초안 PR까지" },
            { slug: "context", title: "컨텍스트 구조", description: "에이전트가 CLAUDE.md · 규칙 · 용어 · 결정 노트를 읽는 때" },
            { slug: "testing", title: "테스트와 녹화", description: "테스트의 사다리와 녹화 재생" },
            { slug: "conventions", title: "코드 스타일과 커밋", description: "글 · 코드 · 커밋 메시지의 모양" },
        ],
    },
    {
        title: "레퍼런스",
        pages: [
            { slug: "commands", title: "명령", description: "세 저장소에서 쓰는 명령 모음" },
            { slug: "glossary", title: "용어집", description: "세 제품의 말과 코드 이름" },
        ],
    },
];

/** 첫 페이지. `/docs` 에 선다 */
export const HOME_SLUG = "introduction";

export const DOC_PAGES: ReadonlyArray<DocPage & { readonly group: string }> =
    DOC_GROUPS.flatMap((group) => group.pages.map((page) => ({ ...page, group: group.title })));

/** 페이지의 주소. 첫 페이지는 `/docs` 다 */
export const docHref = (slug: string): string => (slug === HOME_SLUG ? "/docs" : `/docs/${slug}`);

/** 주소의 조각을 푼다. 퍼센트 인코딩이 깨졌으면 아무 페이지와도 맞지 않는 빈 글자다 */
const decoded = (segment: string): string =>
{
    try
    {
        return decodeURIComponent(segment);
    }
    catch
    {
        return "";
    }
};

/** 주소의 조각에서 페이지를 찾는다. 조각이 없으면 첫 페이지, 둘 이상이거나 모르는 이름이면 `undefined` 다 */
export const pageOf = (segments: ReadonlyArray<string> | undefined): (DocPage & { readonly group: string }) | undefined =>
{
    if (segments === undefined || segments.length === 0)
    {
        return DOC_PAGES.find((page) => page.slug === HOME_SLUG);
    }

    if (segments.length > 1)
    {
        return undefined;
    }

    const slug = decoded(segments[0] ?? "");

    return slug === HOME_SLUG ? undefined : DOC_PAGES.find((page) => page.slug === slug);
};

/** 차례에서 앞뒤 페이지. 그룹을 넘어 이어진다 */
export const neighbours = (slug: string): { readonly previous?: DocPage; readonly next?: DocPage } =>
{
    const index = DOC_PAGES.findIndex((page) => page.slug === slug);

    if (index < 0)
    {
        return {};
    }

    return { previous: DOC_PAGES[index - 1], next: DOC_PAGES[index + 1] };
};
