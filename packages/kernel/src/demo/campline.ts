import { AGENT_TOOLSET, blankConfig, type AgentConfig, type Template } from "@os-playground/agents";

/**
 * 개발 서버의 데모 조직 「캠프라인」(캠핑 용품 브랜드)의 재료. 시드(`seed.ts`)가 이 값으로 실제 화면과 같은 커널 함수를 호출한다.
 *
 * ⚠ 이름 · 이메일 · 회사는 모두 지어낸 것이다. 비밀번호는 로컬 시드 계정과 같은 개발용(`SEED_PASSWORD`)이다.
 * ⚠ 템플릿에 프로젝트의 첫 메시지(`firstMessage`)를 두지 않는다. 첫 메시지는 코디네이터의 세션을 열어 모델을 호출하므로, 시드는 세션을 하나도 열지 않는다.
 */
export const CAMPLINE = {
    name: "캠프라인",
    site: "https://campline.example",
    competitors: "노스필드, 그린캠프",
} as const;

/** 시드 계정 셋(`auth/seed.ts`)에 더하는 Playground 의 사람. 번호는 시드 계정 다음이다 */
export const DEMO_PEOPLE: ReadonlyArray<{ readonly userId: string; readonly email: string; readonly name: string }> = [
    { userId: "00000000-0000-4000-8000-000000000104", email: "design@playground.local", name: "최도윤" },
    { userId: "00000000-0000-4000-8000-000000000105", email: "cs@playground.local", name: "정하은" },
];

const agent = (name: string, description: string, system: string, web = false): AgentConfig =>
{
    const blank = blankConfig(name);

    return {
        ...blank,
        description,
        system,
        tools: web ? [{ type: AGENT_TOOLSET, default_config: { enabled: true, permission_policy: { type: "auto" } } }] : blank.tools,
    };
};

/** 마케팅 팀의 템플릿. 넣으면 에이전트 정의 · 배포된 에이전트 다섯, 팀 코디네이터, 주간 일정, 팀 공간의 프레임, 승인 마케터가 선다 */
export const MARKETING_TEAM: Template = {
    name: "캠핑 브랜드 마케팅 팀",
    description: "시즌 캠페인을 기획하고 카피 · 이미지 브리프 · 성과 보고를 매주 내는 브랜드 마케팅 팀",
    purpose: "{{company}}의 시즌 캠페인을 기획하고, 카피와 이미지를 만들고, 성과를 매주 보고해요.",
    members: [
        {
            key: "manager",
            role: "캠페인 매니저",
            definitionVersion: 1,
            agent: agent(
                "캠페인 매니저",
                "캠페인 일정을 짜고 팀원에게 일을 나누며 승인을 챙긴다",
                "당신은 {{company}} 마케팅 팀의 팀 코디네이터입니다. 캠페인의 목표 · 일정 · 예산을 프로젝트 공간에 정리하고, 리서처 · 카피라이터 · 디자이너 · 분석가에게 스레드로 일을 나누세요. 밖으로 나가는 결과물은 승인 마케터의 확인을 받은 뒤에만 확정합니다.",
            ),
        },
        {
            key: "researcher",
            role: "시장 리서처",
            definitionVersion: 1,
            agent: agent(
                "시장 리서처",
                "캠핑 인구 · 소비 흐름 · 경쟁사 캠페인을 근거와 함께 조사한다",
                "당신은 {{company}}의 시장 리서처입니다. 캠핑 인구와 소비 흐름, 경쟁사({{competitors}})의 캠페인을 조사하고, 숫자마다 출처와 날짜를 적어 프로젝트 공간의 리서치 폴더에 남기세요.",
                true,
            ),
        },
        {
            key: "copywriter",
            role: "카피라이터",
            definitionVersion: 1,
            agent: agent(
                "카피라이터",
                "브랜드 톤 가이드대로 광고 · 상세 페이지 카피를 쓴다",
                "당신은 {{company}}의 카피라이터입니다. 팀 공간의 브랜드 톤 가이드를 먼저 읽고, 리서치의 근거를 바탕으로 광고 · 상세 페이지 카피를 시안 세 개씩 쓰세요. 과장 표현과 확인되지 않은 수치는 쓰지 않습니다.",
            ),
        },
        {
            key: "designer",
            role: "콘텐츠 디자이너",
            definitionVersion: 1,
            agent: agent(
                "콘텐츠 디자이너",
                "카피에 맞춘 이미지 브리프와 채널별 규격을 정리한다",
                "당신은 {{company}}의 콘텐츠 디자이너입니다. 확정된 카피마다 이미지 브리프(장면 · 구도 · 색 · 넣을 글)와 인스타그램 · 네이버 쇼핑 · 자사몰 배너의 규격을 정리하세요.",
            ),
        },
        {
            key: "analyst",
            role: "성과 분석가",
            definitionVersion: 1,
            agent: agent(
                "성과 분석가",
                "채널별 광고 성과와 매출을 모아 주간 보고서를 쓴다",
                "당신은 {{company}}의 성과 분석가입니다. 지난주 채널별 노출 · 클릭 · 전환 · 매출을 모아 지난 캠페인과 견준 주간 보고서를 쓰고, 다음 주에 바꿀 것 세 가지를 제안하세요.",
            ),
            budgetUsd: 2,
        },
    ],
    lead: "manager",
    apps: [],
    schedules: [
        { member: "researcher", expression: "0 9 * * 1", timezone: "Asia/Seoul", message: "이번 주 캠핑 시장에서 눈에 띄는 흐름 다섯 개를 출처와 함께 정리해 주세요." },
        { member: "analyst", expression: "0 17 * * 5", timezone: "Asia/Seoul", message: "이번 주 {{company}} 캠페인 성과 보고서를 써 주세요." },
    ],
    approvals: [
        { key: "marketer", label: "승인 마케터", description: "밖으로 나가는 카피와 이미지를 확정 전에 읽고 승인하는 사람" },
    ],
    space: [
        {
            path: "브랜드-톤-가이드.md",
            content: "# {{company}} 브랜드 톤 가이드\n\n- 독자에게 해요체로 말한다.\n- 「자연을 집처럼」이 브랜드 문장이다. 거창한 모험보다 편안한 하룻밤을 그린다.\n- 무게 · 설치 시간 · 방수 등급은 상세 페이지의 실측값만 쓴다.\n- 경쟁사({{competitors}})를 깎아내리지 않는다.\n",
        },
        {
            path: "체크리스트/광고-심의-점검표.md",
            content: "# 광고 심의 점검표\n\n1. 「최고」 「유일」 같은 최상급 표현이 없는가\n2. 할인율과 기간이 상세 페이지와 같은가\n3. 사진 속 제품이 실제 판매 구성과 같은가\n4. 후기 인용에 출처와 날짜가 있는가\n",
        },
    ],
    project: {
        purpose: "{{site}} 의 이번 시즌 캠페인을 기획하고 카피 · 이미지 · 성과 보고까지 마쳐요.",
        folders: ["리서치", "카피", "이미지-브리프", "보고서"],
        files: [
            { path: "캠페인-브리프.md", content: "# 캠페인 브리프\n\n- 회사: {{company}}\n- 사이트: {{site}}\n- 목표:\n- 기간:\n- 예산:\n- 핵심 제품:\n" },
        ],
        schedules: [
            { member: "analyst", expression: "0 18 * * 5", timezone: "Asia/Seoul", message: "이 프로젝트의 주간 성과를 보고서 폴더에 정리해 주세요." },
        ],
    },
    variables: [
        { name: "company", label: "회사 이름", kind: "text", required: true },
        { name: "site", label: "사이트 주소", kind: "url", required: true },
        { name: "competitors", label: "경쟁사", kind: "list", required: false, description: "줄이나 쉼표로 나눠 적어요" },
    ],
};

/** 시드가 드라이브에 더 쓰는 파일. 공간은 시드가 고른다(`org` · 마케팅 팀 · 가을 캠페인 · 신제품 출시) */
export const DEMO_FILES = {
    org: [
        {
            path: "회사-소개.md",
            content: "# 캠프라인\n\n캠핑 용품을 만들고 자사몰 · 네이버 쇼핑 · 오프라인 매장 셋에서 팔아요.\n\n- 세운 해: 2019\n- 사람: 다섯\n- 주력: 원터치 텐트, 경량 체어, 감성 랜턴\n- 브랜드 문장: 자연을 집처럼\n",
        },
        {
            path: "제품-목록.md",
            content: "# 제품 목록\n\n| 제품 | 값 | 무게 | 비고 |\n|---|---|---|---|\n| 원터치 텐트 4인 | 389,000원 | 8.2kg | 설치 90초, 방수 3,000mm |\n| 경량 체어 | 79,000원 | 1.1kg | 가을 캠페인 주력 |\n| 감성 랜턴 | 49,000원 | 0.4kg | USB-C 충전, 12시간 |\n| 차박 매트 | 129,000원 | 2.6kg | 신제품, 12월 출시 |\n",
        },
    ],
    team: [
        {
            path: "memory/MEMORY.md",
            content: "# 마케팅 팀 핵심 메모리\n\n- 카피는 시안 셋을 내고 승인 마케터(이서연)가 선택한다.\n- 주간 보고는 금요일 오후 다섯 시까지 보고서 폴더에 둔다.\n- 이미지 생성은 쓰지 않고 브리프만 만든다. 촬영은 최도윤 님이 한다. [[촬영-일정]]\n",
        },
        {
            path: "memory/촬영-일정.md",
            content: "---\nname: 촬영-일정\ndescription: 제품 촬영은 격주 수요일, 스튜디오 예약은 최도윤 님이 한다\n---\n\n제품 촬영은 격주 수요일 오전이고, 스튜디오 예약과 소품 준비는 최도윤 님이 맡는다. 촬영 전주 금요일까지 이미지 브리프가 있어야 한다.\n",
        },
    ],
    autumn: [
        {
            path: "캠페인-브리프.md",
            content: "# 가을 캠페인 브리프\n\n- 회사: 캠프라인\n- 사이트: https://campline.example\n- 목표: 경량 체어 · 감성 랜턴 묶음 판매 2,000세트\n- 기간: 2026-11-10 ~ 2026-11-30\n- 예산: 1,200만 원(인스타그램 60% · 네이버 쇼핑 40%)\n- 핵심 제품: 경량 체어, 감성 랜턴\n- 독자: 처음 캠핑을 시작하는 20 · 30대\n",
        },
        {
            path: "리서치/20대-캠핑-인구.md",
            content: "# 20대 캠핑 인구\n\n⚠ 아래 수치는 데모용 예시이고 실제 통계가 아니에요. 리서처가 출처를 찾아 바꿔야 해요.\n\n- 지난해 캠핑 경험자 가운데 20대 비중: 약 22%(예시)\n- 처음 산 장비 1위: 의자 · 테이블\n- 정보를 얻는 곳: 인스타그램 릴스, 유튜브 브이로그\n",
        },
        {
            path: "카피/메인-카피-초안.md",
            content: "# 메인 카피 초안\n\n1. 가벼운 의자 하나면, 어디든 우리 집 마당이 돼요.\n2. 첫 캠핑은 앉을 자리부터. 1.1kg 경량 체어와 랜턴을 함께.\n3. 가을밤이 길어질수록, 랜턴은 따뜻해져요.\n\n승인: 아직\n",
        },
        {
            path: "memory/MEMORY.md",
            content: "# 가을 캠페인 핵심 메모리\n\n- 납기는 매월 말일이다. 이번 캠페인은 11월 30일에 끝난다.\n- 묶음 할인은 15%이고 쿠폰과 겹치지 않는다. [[할인-조건]]\n",
        },
        {
            path: "memory/할인-조건.md",
            content: "---\nname: 할인-조건\ndescription: 가을 캠페인 묶음 할인 15%, 쿠폰 중복 불가, 무료 배송 5만 원 이상\n---\n\n경량 체어와 감성 랜턴을 함께 사면 15% 할인한다. 다른 쿠폰과 겹치지 않고, 5만 원 이상이면 배송비가 없다.\n",
        },
    ],
    launch: [
        {
            path: "출시-계획.md",
            content: "# 차박 매트 출시 계획(비공개)\n\n- 출시일: 2026-12-08\n- 값: 129,000원(얼리버드 109,000원)\n- 공개 전까지 이 채널 밖에 알리지 않는다.\n",
        },
    ],
} as const;

/** 시드가 채널 본문에 남기는 사람의 메시지. 받는 이를 호출하지 않아 세션이 열리지 않는다 */
export const DEMO_MESSAGES = {
    team: [
        { by: "colleague", text: "이번 주 금요일까지 가을 캠페인 메인 카피 시안 세 개가 필요해요. 톤 가이드 꼭 봐 주세요." },
        { by: "designer", text: "다음 주 수요일 촬영이라 이미지 브리프는 이번 주 금요일까지 받을게요." },
    ],
    autumn: [
        { by: "owner", text: "예산은 1,200만 원으로 확정했어요. 인스타그램 60, 네이버 쇼핑 40으로 나눠요." },
    ],
} as const;
