# extension

사람의 Chrome 을 DM 의 에이전트에게 잇는 확장입니다(Manifest V3, 2026-11-09). 왜 이렇게 정했는지는
`docs/decisions/2026-11-09-사람이-앉아-있을-때는-그-사람의-브라우저를-확장으로-잇는다.md` 에 있습니다.

| 파일 | 맡는 것 |
|---|---|
| `src/background.ts` | 서비스 워커. 창의 `/api/browser-links/commands` 에 잇기 열쇠로 긴 폴링을 걸어 명령(`open` · `snapshot` · `click` · `type` · `tabs`)을 꺼내고, 「OS Playground」 탭 묶음에서 한 뒤 답한다. 30초 알람이 끊긴 폴링을 다시 건다 |
| `src/options.ts` · `static/options.html` | 설정 화면(팝업과 같다). 창 주소와 연결 코드(코드의 잇기 열쇠)를 받아 그 출처 하나에만 닿을 권한을 청하고 열쇠가 맞는지 한 번 물어본 뒤 둔다 |
| `src/snapshot.ts` | 순수한 조각: 접근성 트리를 ref 를 단 글로(`snapshotText` · `axNodesOf`), 긴 쪽을 한도 안에서 나눠 싣기(`pageOfSnapshot`: `offset` 으로 이어 읽고 `find` 로 그 글이 든 줄과 앞뒤 두 줄을 줄 번호와 함께, `find` 를 주면 `offset` 은 보지 않는다), 탭 번호(`TabRefs`: `t1` · `t2`, 다시 쓰지 않는다), 창 주소의 확인(`connectionIssue`: https 와 내 컴퓨터의 http 만) |
| `build.mjs` | `dist/` 에 짓는다. `chrome://extensions` 에서 「압축해제된 확장 프로그램을 로드합니다」로 `dist` 를 고른다 |

## 지키는 것

- ⚠ **묶음 밖의 탭은 다루지 않는다.** 명령은 늘 이 확장이 만든 묶음(번호를 `storage.session` 에 둔다, 제목으로 찾지 않는다) 안의 탭에서 하고, 사람의 다른 탭 · 북마크 · 기록은 읽지 않는다.
- 화면의 글은 「잇기」 대신 「연결」이라 부른다(연결 코드 · 연결하기 · 연결 끊기).
- ⚠ **누가 어느 브라우저를 쓰는지는 서버가 정한다.** 확장은 판정하지 않고 받은 명령만 한다. 명령에는 조직 · 세션 · 사람의 번호가 실려 오지 않는다.
- ⚠ 열쇠는 `chrome.storage.local` 에만 두고 그 창의 주소 말고 어디에도 보내지 않는다. 권한은 그 창의 출처 하나만 청한다.
- ⚠ 글은 `Input.insertText` 로 넣는다. 키를 하나씩 보내면 한글이 조합되지 않는다.
- chrome API 를 부르는 코드는 `background.ts` · `options.ts` 에만 두고, 잴 수 있는 규칙은 `snapshot.ts` 로 빼 vitest 로 잰다.
