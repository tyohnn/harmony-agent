import { AGENT_TOOLS } from "./agents";
import { BROWSER_TOOLS } from "./browser";
import { PROJECT_TOOLS } from "./channel";
import { DRIVE_TOOLS } from "./drive";
import { MEMORY_TOOLS } from "./memory";
import type { SystemTool } from "./registry";
import { RELAY_TOOLS } from "./relay";
import { SKILL_TOOLS } from "./skill";
import { TASK_TOOLS } from "./task";
import { THREAD_TOOLS } from "./thread";
import { threadOpen } from "./thread-open";
import { WAKE_TOOLS } from "./wake";
import { WORKFLOW_TOOLS } from "./workflow";

/**
 * 고용한 에이전트가 연 세션에 붙는 시스템 도구 모두. 새 묶음은 그 묶음의 파일에서 `defineTool` 로 만들고 여기에 한 줄을 더한다.
 * 드라이브 넷 · 채널 둘 · 스레드 열기 하나(`thread.open`, 2026-11-11) · 에이전트 나열 하나(`agent.list`) · 말 전하기 둘(`thread.send` · `coordinator.send`) · 스레드 끝내기 하나(`thread.done`, 10c-5) ·
 * 메모리 여섯(`memory.*`, 2026-11-06) · 프로젝트 보드의 작업 열(`task.*`, 2026-11-23, 채널의 계획 `plan.*` 를 갈음했다) · 이 세션의 재실행 셋(`wake.*`, 2026-11-06) · 독립 스킬의 새 버전 제안 하나(`skill.propose`, 2026-11-06) · 사람의 브라우저 다섯(`browser.*`, 2026-11-09) · 워크플로(`workflow.*`, 2026-11-26)이다.
 */
export const SYSTEM_TOOLS: ReadonlyArray<SystemTool> = [
    ...DRIVE_TOOLS,
    ...PROJECT_TOOLS,
    threadOpen,
    ...AGENT_TOOLS,
    ...RELAY_TOOLS,
    ...THREAD_TOOLS,
    ...MEMORY_TOOLS,
    ...TASK_TOOLS,
    ...WAKE_TOOLS,
    ...SKILL_TOOLS,
    ...BROWSER_TOOLS,
    ...WORKFLOW_TOOLS,
];
