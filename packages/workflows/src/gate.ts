import type { ToolPolicy } from "@os-playground/apps";

/**
 * 워크플로의 도구 호출 하나를 어떻게 할지. `run` 은 바로 실행하고, `refuse` 는 실행하지 않고 `refused` 오류를 코드에 돌려준다.
 * 워크플로에는 묻는 갈래가 없다. 승인이 필요한 자리는 작성자가 `ctx.approve()` 노드를 넣는다.
 */
export type ToolGate = "run" | "refuse";

/**
 * 도구 권한의 겹들(조직의 도구 권한 같은)을 워크플로의 판정 하나로 접는다.
 * ⚠ **워크플로는 승인 없이 자동으로 돈다**(2026-11-26 사람이 정했다). 그래서 「늘 묻기」는 워크플로에서 묻지 않고 실행한다.
 *    2026-11-25 의 「늘 묻기는 받은편지함 승인을 기다린다」를 바꾼 것이다.
 * ⚠ 「끄기」(막기)는 그대로 지킨다. 워크플로라고 막힌 도구가 열리지 않는다.
 */
export const workflowToolGate = (layers: ReadonlyArray<ToolPolicy | undefined>): ToolGate => layers.includes("block") ? "refuse" : "run";
