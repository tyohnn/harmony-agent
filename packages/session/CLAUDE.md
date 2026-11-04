# session

세션의 도메인입니다. 사건의 모양, 녹취의 형식, 사건을 화면 상태로 접는 순수 함수를 둡니다. `effect` 밖의 런타임 의존을 넣지 않습니다.

| 파일 | 맡는 것 |
|---|---|
| `events.ts` | `SessionEvent` · `TimedEvent`(Effect Schema). 창으로 가는 흐름과 녹취가 이 모양이다 |
| `recording.ts` | 녹취 JSONL 의 머리와 줄, 경로 자리표시(`{{cwd}}` · `{{root}}`), 사람의 말마다 차례로 자르기(`splitTurns`) |
| `view.ts` | `reduce` · `fold`. 같은 사건을 같은 차례로 넣으면 늘 같은 화면 상태가 나온다 |
| `describe.ts` | 도구 호출의 한 줄, 승인의 제목과 칸, 사건 곁칸의 한 줄. 승인의 제목은 화면의 글이라 해요체다 |
- ⚠ `session.finished` 는 한 차례의 끝이다. 이어 말하면(`user.said`) 세션이 다시 돈다.

- ⚠ 사건의 칸을 고치면 지난 녹취를 읽지 못한다. 칸을 더할 때는 `optionalKey` 로 더한다.
- 규칙은 테스트 이름이 정본이다. 규칙을 바꾸면 테스트 이름부터 고친다.
