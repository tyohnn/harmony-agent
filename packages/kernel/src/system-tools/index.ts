import { CHANNEL_TOOLS } from "./channel";
import { DRIVE_TOOLS } from "./drive";
import { INBOX_TOOLS } from "./inbox";
import { MEMORY_TOOLS } from "./memory";
import type { SystemTool } from "./registry";
import { RELAY_TOOLS } from "./relay";
import { THREAD_TOOLS } from "./thread";

/**
 * 배포가 연 세션에 붙는 시스템 도구 모두. 새 묶음은 그 묶음의 파일에서 `defineTool` 로 만들고 여기에 한 줄을 더한다.
 * 드라이브 넷 · 채널 넷 · 받은편지함 하나(`inbox.report`) · 말 전하기 둘(`thread.send` · `coordinator.send`) · 스레드 끝내기 하나(`thread.done`, 10c-5) ·
 * 메모리 여섯(`memory.*`, 2026-11-06)이다.
 */
export const SYSTEM_TOOLS: ReadonlyArray<SystemTool> = [
    ...DRIVE_TOOLS,
    ...CHANNEL_TOOLS,
    ...INBOX_TOOLS,
    ...RELAY_TOOLS,
    ...THREAD_TOOLS,
    ...MEMORY_TOOLS,
];
