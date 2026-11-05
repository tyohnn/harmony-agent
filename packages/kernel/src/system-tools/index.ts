import { DRIVE_TOOLS } from "./drive";
import type { SystemTool } from "./registry";

/**
 * 배포가 연 세션에 붙는 시스템 도구 모두. 새 묶음은 그 묶음의 파일에서 `defineTool` 로 만들고 여기에 한 줄을 더한다.
 * 다음 차례는 채널 도구(`channel.read` · `channel.search` · `thread.open` · `summary.update`)다.
 */
export const SYSTEM_TOOLS: ReadonlyArray<SystemTool> = [...DRIVE_TOOLS];
