import { AGENT_TOOLSET, blankConfig, type AgentConfig } from "@os-playground/agents";
import type { Template } from "../template";

/**
 * 첫 템플릿 후보인 사내 SEO/GEO 콘텐츠 팀(`docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md` 4번).
 * 도메인 · 커널 테스트가 함께 쓰는 본보기다.
 *
 * 에이전트 여섯(키워드 리서처 · 콘텐츠 기획자 · 작성자 · GEO 검수자 · 발행 담당 · 성과 분석가)과 사람 승인 자리 하나(사내 마케터)로
 * 짠다. 팀장은 콘텐츠 기획자이고, 리서처 · 기획자 · 분석가가 매주 정해진 때에 일을 시작한다.
 *
 * ⚠ 채울 칸은 넷이다: 회사 이름(`company`) · 사이트 주소(`site`) · 경쟁사(`competitors`) · 언어(`language`).
 * ⚠ 프로젝트 템플릿의 브리프 틀에 있는 `{{키워드}}` 는 일부러 선언하지 않았다. 넣는 조직이 아니라 글쓴이 에이전트가 채울 자리라서,
 *    채울 때 그대로 남고 「선언하지 않은 자리표시」로만 알려야 한다.
 */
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

export const SEO_GEO_TEAM: Template = {
    name: "SEO/GEO 콘텐츠 팀",
    description: "검색과 AI 답변에 함께 잡히는 콘텐츠를 매주 기획하고 쓰고 발행하는 사내 마케팅 팀",
    purpose: "{{company}}의 글이 검색과 AI 답변에 함께 잡히도록 매주 기획하고 쓰고 발행해요.",
    members: [
        {
            key: "researcher",
            role: "키워드 리서처",
            definitionVersion: 1,
            agent: agent(
                "키워드 리서처",
                "검색어와 AI 답변에서 자주 묻는 질문을 찾는다",
                "당신은 {{company}}의 키워드 리서처입니다. {{site}} 가 다루는 주제에서 검색량이 오르는 키워드와 AI 답변에 자주 나오는 질문을 찾고, 경쟁사({{competitors}})가 이미 잡은 키워드는 따로 표시하세요. 결과는 {{language}}로 씁니다.",
                true,
            ),
        },
        {
            key: "planner",
            role: "콘텐츠 기획자",
            definitionVersion: 1,
            agent: agent(
                "콘텐츠 기획자",
                "키워드로 이번 주의 글감과 브리프를 정하고 팀에 일을 나눈다",
                "당신은 {{company}} 콘텐츠 팀의 팀장입니다. 리서처가 찾은 키워드로 이번 주에 쓸 글 세 편을 고르고, 팀 공간의 브랜드 톤 가이드를 따라 브리프를 써서 작성자에게 넘기세요.",
            ),
        },
        {
            key: "writer",
            role: "작성자",
            definitionVersion: 1,
            agent: agent(
                "작성자",
                "브리프대로 원고를 쓴다",
                "당신은 {{company}}의 콘텐츠 작성자입니다. 브리프와 브랜드 톤 가이드를 따라 {{language}}로 원고를 쓰고, 질문에 바로 답하는 문단을 글머리에 두세요.",
            ),
        },
        {
            key: "geo_checker",
            role: "GEO 검수자",
            definitionVersion: 1,
            agent: agent(
                "GEO 검수자",
                "원고가 AI 답변에 인용되기 좋은지 검수한다",
                "당신은 GEO 검수자입니다. 원고가 AI 답변에 인용되기 좋은지 팀 공간의 GEO 점검표로 확인하고, 고칠 곳을 원고 옆에 적으세요.",
            ),
        },
        {
            key: "publisher",
            role: "발행 담당",
            definitionVersion: 1,
            agent: agent(
                "발행 담당",
                "승인받은 원고를 CMS 에 올린다",
                "당신은 {{site}} 의 발행 담당입니다. 승인 마케터가 승인한 원고만 CMS 에 올리고, 올린 주소를 프로젝트 공간에 남기세요.",
            ),
            budgetUsd: 2,
        },
        {
            key: "analyst",
            role: "성과 분석가",
            definitionVersion: 1,
            agent: agent(
                "성과 분석가",
                "발행한 글의 검색 · AI 답변 노출을 재고 보고한다",
                "당신은 {{company}}의 성과 분석가입니다. 지난주에 발행한 글의 검색 노출과 AI 답변 인용을 재고, 경쟁사({{competitors}})와 견준 주간 보고서를 {{language}}로 쓰세요.",
            ),
        },
    ],
    lead: "planner",
    apps: [
        { appId: "search-console", permissions: ["conversation.read"], reason: "대화에서 고른 키워드의 검색 노출을 잰다" },
        { appId: "cms", permissions: ["conversation.read", "memory.read"], reason: "승인받은 원고를 발행하고 발행 담당이 기억한 지난 주소를 읽는다" },
    ],
    schedules: [
        { member: "researcher", expression: "0 9 * * 1", timezone: "Asia/Seoul", message: "이번 주 {{company}} 키워드 후보 스무 개를 찾아 팀 공간에 정리해 주세요." },
        { member: "planner", expression: "0 11 * * 1", timezone: "Asia/Seoul", message: "리서처가 정리한 키워드로 이번 주 글 세 편의 브리프를 써 주세요." },
        { member: "analyst", expression: "0 17 * * 5", timezone: "Asia/Seoul", message: "이번 주 {{site}} 의 성과 보고서를 써 주세요." },
    ],
    approvals: [
        { key: "marketer", label: "승인 마케터", description: "발행 전에 원고를 읽고 승인하는 사내 마케터" },
    ],
    space: [
        {
            path: "브랜드-톤-가이드.md",
            content: "# {{company}} 브랜드 톤 가이드\n\n- 언어: {{language}}\n- 독자에게 해요체로 말한다.\n- 과장하지 않고 수치와 출처를 함께 적는다.\n- 경쟁사({{competitors}})를 깎아내리지 않는다.\n",
        },
        {
            path: "체크리스트/GEO-점검표.md",
            content: "# GEO 점검표\n\n1. 첫 문단이 질문에 바로 답하는가\n2. 출처와 날짜가 있는가\n3. 제목과 소제목이 질문의 꼴인가\n",
        },
    ],
    project: {
        purpose: "{{site}} 에 이번 달 올릴 글을 기획하고 발행해요.",
        folders: ["리서치", "원고", "보고서"],
        files: [
            { path: "브리프.md", content: "# {{company}} 콘텐츠 브리프\n\n- 키워드: {{키워드}}\n- 사이트: {{site}}\n- 독자가 묻는 질문:\n" },
        ],
        firstMessage: "{{site}} 에 이번 달에 올릴 글의 계획을 세워 주세요. 팀 공간의 브랜드 톤 가이드를 먼저 읽어 주세요.",
        schedules: [
            { member: "analyst", expression: "0 18 * * 5", timezone: "Asia/Seoul", message: "이 프로젝트의 주간 성과를 보고서 폴더에 정리해 주세요." },
        ],
    },
    variables: [
        { name: "company", label: "회사 이름", kind: "text", required: true },
        { name: "site", label: "사이트 주소", kind: "url", required: true },
        { name: "competitors", label: "경쟁사", kind: "list", required: false, description: "줄이나 쉼표로 나눠 적어요" },
        { name: "language", label: "언어", kind: "choice", required: true, default: "한국어", options: ["한국어", "English", "日本語"] },
    ],
};
