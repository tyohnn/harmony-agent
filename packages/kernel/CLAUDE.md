# kernel

Agent SDK 어댑터입니다. 실물 세션과 녹취 재생이 같은 사건(`@os-playground/session` 의 `SessionEvent`)을 같은 차례로 냅니다.

| 파일 | 맡는 것 |
|---|---|
| `config.ts` | 환경 변수(`KERNEL_MODE` · `KERNEL_MODEL` · `KERNEL_REPLAY_SPEED` · 열쇠)와 SDK 에 넘길 환경. 열쇠는 `CLAUDE_API_KEY` 를 먼저 쓴다 |
| `real.ts` | `query()` 로 실물 세션을 돌린다. 승인은 `canUseTool`, 훅은 SDK 의 `HOOK_EVENTS` 를 모두 듣는다. 이어 갈 때는 `resume` |
| `normalize.ts` | SDK 메시지를 사건으로 옮긴다. 문맥 크기는 흐름의 `message_start` 에서 잰다 |
| `replay.ts` | 녹취의 한 차례를 다시 낸다. 승인은 지금 사람에게 묻는다 |
| `run.ts` | 실물과 재생이 함께 따르는 모양(`emit` · `ask`) |
| `recordings.ts` | `recordings/` 의 녹취를 찾고 새 녹취를 연다 |
| `logs.ts` | 세션 기록(`.sessions/log/<id>.jsonl`). 모든 세션의 사건을 녹취와 같은 형식으로 남기고 목록을 읽는다 |
| `meta.ts` | 세션의 꼬리표(`.sessions/meta/<id>.json`). 사람이 바꾼 이름 · 보관 · 고정 · 속한 프로젝트 |
| `workspace.ts` | 본보기 저장소를 임시 폴더에 복사하고 git 저장소로 만든다 |
| `attachments.ts` | 말에 붙인 파일을 작업 폴더의 `.attachments/` 에 두고, 그림은 모델에 그림으로 보낸다 |
| `changes.ts` | 작업 폴더에서 바뀐 파일(첫 커밋과 견준다)과 패치 |
| `files.ts` | 작업 폴더의 파일 나무와 내용. 작업 폴더 밖은 읽지 않는다 |
| `registry.ts` | 세션의 장부. 도는 세션 · 대기열 · 구독 · 승인의 답. 메모리에 없으면 세션 기록에서 다시 세운다 |
| `turns.ts` | 차례. 열기 · 이어 말하기 · 대기열 · 멈춤 · 지금 보내기 |
| `catalog.ts` | 세션의 목록과 꼬리표 바꾸기 · 지우기, 작업 폴더의 파일, 입력칸이 쓸 능력(슬래시 명령 · 커넥터) |
| `projects.ts` | 프로젝트(`.sessions/projects/<id>.json`)와 규칙으로 도는 코디네이터 v0 |
| `sessions.ts` | 위 넷(`registry` · `turns` · `catalog`)을 모아 내보낸다 |

## 지키는 것

- ⚠ **작업 폴더는 저장소 밖이다.** 저장소 안에 두면 에이전트가 이 저장소의 CLAUDE.md 를 읽고 git 뿌리가 이 저장소가 된다.
- ⚠ **SDK 에 넘기는 환경을 새로 짠다.** 바깥 클로드 코드 세션의 `CLAUDE*` · `ANTHROPIC_*` 를 걷고, `CLAUDE_CONFIG_DIR` 을
  `.sessions/.claude` 로 돌린다. 사람의 `~/.claude` 설정은 읽지 않는다(`settingSources: ["project"]`).
- ⚠ **권한 방식의 기본은 실물 앱처럼 「자동」(`auto`)이다.** 자동이면 SDK 가 사람에게 묻지 않는다. 승인 카드를 보려면 입력칸에서
  「승인 요청」(`default`)을 고른다. `recordings/` 의 녹취는 모두 `default` 로 떴다.
- ⚠ **한 세션에 차례는 하나씩만 돈다.** 도는 동안 온 말은 대기열에 서고, 「지금 보내기」는 도는 차례를 멈춘 뒤 그 말을 보낸다.
  차례마다 `query()` 를 새로 열기 때문에 도는 차례에 말을 끼워 넣지 못한다.
- 듣지 않는 훅은 훅이 기본 동작을 대신하는 `WorktreeCreate` · `WorktreeRemove` 둘뿐이다. `real.test.ts` 가 SDK 의 목록과 대조한다.
- 재생으로 이어 말하면 녹취의 다음 차례(`splitTurns`)를 낸다. 녹취의 말과 다르면 그 차례만 `session.failed` 로 멈춘다.
- 실물 녹취를 다시 뜨면 `recorded.test.ts` 와 창의 e2e 가 단언한 수치(도구 수 · 턴 · 비용)를 새 녹취에 맞춰 고친다.
