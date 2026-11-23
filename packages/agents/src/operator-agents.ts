import type { MarketCategory } from "./agent-market";
import { blankConfig, type AgentConfig } from "./definition";
import { withToolEnabled } from "./toolsets";

/**
 * 운영이 올리는 마켓 게시본(2026-11-23, `docs/decisions/2026-11-23-에이전트-마켓플레이스는-심사를-거치고-스토어-앱만-쓴다.md`). 예전에 창의 탐색과 만들기 화면에
 * 박혀 있던 템플릿(`apps/shell/src/lib/agentTemplates.ts`)을 옮겼다. 서버가 뜰 때 커널의 `ensureOperatorListings` 가 열쇠(`key`)마다 게시본 하나로 맞추고,
 * 설정이 바뀌었으면 새 버전을 더한다. 받는 쪽에는 다른 마켓 게시본과 같게 서고 「고용하기」로 그대로 고용한다.
 *
 * ⚠ 운영의 게시본은 심사를 지나지 않는다(이 파일이 리뷰를 거친 코드다). 그 대신 앱 칸을 늘 적는다. 앱 칸이 없으면 받는 사람의 앱이 모두 실린다.
 * ⚠ 도구 권한(늘 허용 · 늘 묻기)은 적지 않는다(2026-11-18). 쓰지 않을 기본 제공 도구를 끄기만 하고, 권한은 고용한 사람이 정한다.
 *    바깥 서비스는 스토어의 앱 번호로 적고, 받는 사람이 추가하지 않았으면 세션에 실리지 않는다.
 */
export interface OperatorAgent
{
    /** 게시본을 맞추는 열쇠. 바꾸면 다른 게시본이 선다 */
    readonly key: string;
    readonly categories: ReadonlyArray<MarketCategory>;
    readonly config: AgentConfig;
}

/** 쓰지 않을 기본 제공 도구를 끈다 */
const without = (config: AgentConfig, names: ReadonlyArray<string>): AgentConfig => names.reduce((current, name) => withToolEnabled(current, name, false), config);

const base = (name: string, description: string, system: string, apps: ReadonlyArray<string> = []): AgentConfig => ({ ...blankConfig(name), description, system, apps: [...apps] });

export const OPERATOR_AGENTS: ReadonlyArray<OperatorAgent> = [
    {
        key: "reviewer",
        categories: ["engineering"],
        config: without(base("코드 리뷰어", "바뀐 코드를 읽고 위험한 곳과 고칠 곳을 근거와 함께 짚어요. 파일은 고치지 않아요.", "당신은 꼼꼼한 코드 리뷰어입니다. `git diff` 로 바뀐 곳을 읽고, 버그 · 보안 · 읽기 어려운 곳을 줄 번호와 이유를 들어 짚습니다. 파일은 고치지 않습니다."), ["write", "edit"]), // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
    },
    {
        key: "tester",
        categories: ["engineering"],
        config: base("테스트 작성자", "고칠 코드에 맞는 테스트를 먼저 쓰고, 실패하는 것을 확인한 뒤 고쳐요.", "고치기 전에 실패하는 테스트를 먼저 씁니다. 테스트가 빨간 것을 확인하고, 가장 작은 고침으로 초록을 만든 뒤 무엇을 바꿨는지 짧게 적습니다."), // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
    },
    {
        key: "docs",
        categories: ["docs"],
        config: base("문서 정리", "README의 오타와 낡은 명령을 코드와 맞춰 고쳐요.", "README와 문서의 명령 · 파일 이름 · 옵션이 실제 코드와 같은지 확인하고, 다른 곳만 고칩니다. 고친 줄마다 근거가 된 코드의 자리를 적습니다."), // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
    },
    {
        key: "bug-hunter",
        categories: ["engineering"],
        config: without(base("버그 사냥꾼", "코드베이스를 훑고, 재현으로 증명할 수 있는 버그만 알려요.", "코드를 훑어 버그를 찾되, 명령으로 재현한 것만 알립니다. 재현하지 못한 의심은 따로 적고 버그라고 부르지 않습니다."), ["write", "edit"]), // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
    },
    {
        key: "incident",
        categories: ["operations"],
        config: base("인시던트 정리", "Sentry 알림을 읽고 원인으로 보이는 커밋을 찾아 Linear 티켓을 만들어요.", "Sentry 의 이슈를 읽고 스택의 맨 위 파일과 최근 커밋을 찾습니다. 심각도와 되돌릴 커밋을 담아 Linear 티켓을 만듭니다.", ["sentry", "linear"]), // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
    },
    {
        key: "researcher",
        categories: ["research"],
        config: base("리서처", "웹을 찾아 읽고, 출처를 붙인 정리 문서를 써요.", "질문에 답하려고 웹을 찾고 읽습니다. 주장마다 출처 주소를 붙이고, 확인하지 못한 것은 확인하지 못했다고 적습니다. 결과는 report.md 에 씁니다."), // ux-writing: 시스템 프롬프트는 모델이 읽는 글이다
    },
];
