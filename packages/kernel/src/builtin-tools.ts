/**
 * 클로드 코드의 내장 도구 가운데 커널이 켜고 끄는 것(2026-11-06, 사람의 결정). 에이전트 정의의 기본 제공 도구 여섯(`@os-playground/agents` 의
 * `BUILTIN_TOOLS`)과 따로, 모든 실물 턴에 같게 건다.
 *
 * ⚠ **끄는 것은 세션 안에서만 살거나 받을 곳이 없는 도구다.** 근거는 클로드 코드 문서(tools-reference · scheduled-tasks · cross-session-messaging)다.
 *    - `CronCreate` · `CronDelete` · `CronList` · `ScheduleWakeup`: 실행되는 클로드 코드 프로세스 안의 예약이다. 커널은 턴마다 `query()` 를 새로 열고
 *      `resume` 으로 이어서 턴 사이에 프로세스가 없다. 같은 일은 시스템 도구 `wake.*`(이 세션을 이어가기로 실행하는 예약)가 맡는다.
 *    - `PushNotification`: 데스크톱 · 원격 제어로 보내는 알림이다. 받을 곳이 없다.
 *    - `SendMessage` · `ListAgents`: 하위 에이전트 · 팀원 · 다른 로컬 세션에 말을 보내고 나열한다. 우리는 하위 에이전트 개념이 아직 없고, 말 전하기는
 *      `thread.send` · `coordinator.send`, 호출할 수 있는 에이전트는 `agent.list` 가 맡는다.
 *    - `EnterWorktree` · `ExitWorktree` · `Workflow`: git 작업 트리와 하위 에이전트 여럿을 부리는 스크립트다. 배포된 에이전트의 컴퓨터와 하위 에이전트가 서면 다시 본다.
 * ⚠ **켜는 것은 작업 목록 도구 넷이다.** 문서상 일부 모델에만 기본으로 붙고 나머지는 `allowedTools` 에 넣어야 붙는다. 녹화의 `init` 에는 하나도
 *    없었다(`20261106-015200`). 작업 목록은 그 세션의 것이고, 채널의 계획은 시스템 도구 `plan.*` 가 따로 맡는다.
 *    `allowedTools` 로 붙고 도구 검색 뒤로 미뤄진다(테이프 `recordings/task-tools`, `docs/findings.md`).
 */
export const OFF_BUILTINS: ReadonlyArray<string> = [
    "CronCreate",
    "CronDelete",
    "CronList",
    "ScheduleWakeup",
    "PushNotification",
    "SendMessage",
    "ListAgents",
    "EnterWorktree",
    "ExitWorktree",
    "Workflow",
];

export const TASK_TOOLS: ReadonlyArray<string> = ["TaskCreate", "TaskGet", "TaskList", "TaskUpdate"];
