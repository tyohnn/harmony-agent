# workflows

코드로 짠 워크플로의 도메인입니다(2026-11-26, `docs/decisions/2026-11-26-워크플로는-노드-SDK-로-짠-코드를-격리해-돌리고-Workflow-SDK-로-잇는다.md`).
순수 규칙만 두고 `effect` 밖의 런타임 의존을 넣지 않습니다. 해석기와 실행은 커널(`packages/kernel/src/workflow`), durable 실행은 창(`apps/shell/src/workflows/workflow-run.ts`)이 맡습니다.

| 파일 | 맡는 것 |
|---|---|
| `node.ts` | 노드의 모양(`WorkflowNode`: 도구 · 에이전트 · HTTP · 승인 · 잠들기 · 정한 시각까지 · 신호. 신호의 `external: true` 는 밖에서 서명해 넣는 신호를 받는 자리다)과 해석기가 넘긴 날것 읽기(`parseNode`), 단계의 결과(`Outcome`) |
| `journal.ts` | 다시 돌리기의 판정(`decideReplay`: 기록의 답 · 새 노드 · 어긋남 · 상한) |
| `inspect.ts` · `tokens.ts` | 올리기 전의 코드 검사(`inspectCode`: 크기 · 문법 · 금지된 전역 · import · 쓰는 앱) |
| `definition.ts` | `defineWorkflow` 의 이름과 트리거(일정 · 웹훅 · 앱 이벤트) |
| `gate.ts` | 워크플로의 도구 권한(`workflowToolGate`: 끄기만 막는다) |
| `approval.ts` · `duration.ts` · `limits.ts` · `json.ts` | 승인의 7일, 시간 글, 한도(`LIMITS`), 기록에 남길 JSON |
| `agent.ts` | 에이전트에게 맡긴 일의 결과 읽기(`agentOutcome` · `agentAnswer`)와 마지막 답 자르기(`clipAnswer`). 창의 durable 워크플로 몸도 들이므로 `agent.ts` · `limits.ts` 는 의존 없이 두고 따로 내보낸다(`./agent` · `./limits`) |

- ⚠ **오류 문구는 코드를 쓴 에이전트가 그것만 보고 고칠 수 있게 무엇을 대신 쓰는지까지 적습니다.** 실행 기록 화면에도 그대로 보입니다.
- ⚠ 노드를 더하면 `node.ts` 의 모양, 커널의 prelude(`sdk-module.ts`), 실행(`engine.ts` · `workflow-run.ts`)을 같은 PR 에서 함께 고칩니다.
