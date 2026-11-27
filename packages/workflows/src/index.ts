/**
 * 코드로 짠 워크플로의 도메인(2026-11-26). 노드의 모양 · 다시 돌리기의 판정 · 올리기 전의 코드 검사 · 정의와 트리거 · 도구 권한 · 한도의 순수 규칙을 여기서 내보낸다.
 * 격리된 해석기와 실행은 커널(`packages/kernel/src/workflow`)이, durable 실행은 창의 Workflow SDK 워크플로가 맡는다.
 */
export { agentAnswer, agentOutcome, clipAnswer } from "./agent";
export { approvalOutcome } from "./approval";
export type { ApprovalResult } from "./approval";
export { isCron, parseDefinition } from "./definition";
export type { Definition, Trigger } from "./definition";
export { parseDuration } from "./duration";
export type { DurationIssue } from "./duration";
export { workflowToolGate } from "./gate";
export type { ToolGate } from "./gate";
export { FORBIDDEN_GLOBALS, inspectCode, missingApps, SDK_MODULE } from "./inspect";
export type { CodeIssue, Inspection } from "./inspect";
export { decideReplay } from "./journal";
export type { ReplayDecision, Step } from "./journal";
export { canonicalJson, isJson } from "./json";
export type { Json } from "./json";
export { LIMITS } from "./limits";
export { describeNode, HTTP_METHODS, parseNode } from "./node";
export type { HttpMethod, NodeIssue, NodeRead, Outcome, WorkflowNode } from "./node";
