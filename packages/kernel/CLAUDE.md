# kernel

Agent SDK 어댑터입니다. 실물 세션과 녹취 재생이 같은 사건(`@os-playground/session` 의 `SessionEvent`)을 같은 차례로 냅니다.

| 파일 | 맡는 것 |
|---|---|
| `config.ts` | 환경 변수(`KERNEL_MODE` · `KERNEL_MODEL` · `KERNEL_REPLAY_SPEED` · 열쇠)와 SDK 에 넘길 환경 |
| `real.ts` | `query()` 로 실물 세션을 돌린다. 승인은 `canUseTool`, 훅은 듣기만 한다 |
| `normalize.ts` | SDK 메시지를 사건으로 옮긴다 |
| `replay.ts` | 녹취를 다시 낸다. 승인은 지금 사람에게 묻는다 |
| `recordings.ts` | `recordings/` 의 녹취를 찾고 새 녹취를 연다 |
| `workspace.ts` | 본보기 저장소를 임시 폴더에 복사하고 git 저장소로 만든다 |
| `sessions.ts` | 도는 세션의 장부. 열기 · 구독 · 승인의 답 |

## 지키는 것

- ⚠ **작업 폴더는 저장소 밖이다.** 저장소 안에 두면 에이전트가 이 저장소의 CLAUDE.md 를 읽고 git 뿌리가 이 저장소가 된다.
- ⚠ **SDK 에 넘기는 환경을 새로 짠다.** 바깥 클로드 코드 세션의 `CLAUDE*` · `ANTHROPIC_*` 를 걷고, `CLAUDE_CONFIG_DIR` 을
  `.sessions/.claude` 로 돌린다. 사람의 `~/.claude` 설정은 읽지 않는다(`settingSources: ["project"]`).
- `permissionMode` 는 `default` 다. 비우면 SDK 가 `auto` 로 시작해 사람에게 묻지 않는다.
- 듣는 훅에서 빼 둔 것(`WorktreeCreate` · `Elicitation` · `PermissionRequest` 등)은 빈 답이 동작을 바꿀 수 있어서다. `real.ts` 머리말.
- 실물 녹취를 다시 뜨면 `recorded.test.ts` 와 창의 e2e 가 단언한 수치(도구 수 · 턴 · 비용)를 새 녹취에 맞춰 고친다.
