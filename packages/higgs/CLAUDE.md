# higgs

프로젝트 공간의 드라이브 Higgs 입니다. 따로 띄우던 Higgs 서버(tyohnn/higgs)를 걷고, 엔진과 저장을 이 패키지 한 곳에 묶었습니다.
앱이 `higgsFromEnv`(`src/from-env.ts`)로 지어 커널의 `installHiggs` 로 넣고, 표는 하모니 Supabase 의 `higgs` 스키마에 os-playground 마이그레이션으로 둡니다.

| 자리 | 맡는 것 |
|---|---|
| `engine/` | Rust 엔진. `higgs-core`(경로 · tree · merge 판정 · 조각 자르기) · `higgs-formats`(CSV · JSONL · Markdown 합치기) · `higgs-hwp`(한글 문서 문단 합치기) · `higgs-wasm`(WASM 으로 내보내는 얇은 층) |
| `wasm/` | `engine/` 을 지은 결과물. 손으로 고치지 않는다 |
| `src/engine.ts` | WASM 을 부르는 진입점(`higgsEngine`): 조각의 끝 자리, 형식마다의 세 갈래 합치기 |
| `src/store.ts` · `memory-store.ts` · `postgres-store.ts` · `contract.ts` | 저장 포트(조각 · commit · head)와 두 구현, 둘을 함께 재는 계약. 표는 `supabase/migrations/20261126001000_higgs_schema.sql` |
| `src/tree.ts` | 파일 목록의 계산: 변경 넣기 · 파일 단위 세 갈래 합치기 · 폴더 자리 겹침 · commit 의 이름 |
| `src/spaces.ts` | 커널이 부르는 세션(`higgsSpaces`: open · tree · read · put · commit). 포트의 모양은 `@os-playground/agents` 의 `store-higgs.ts` 이고 `src/types.ts` 가 다시 내보낸다 |

- ⚠ **엔진의 Rust 를 고치면 `npm run build:engine -w @os-playground/higgs` 로 `wasm/` 을 다시 짓고 함께 커밋합니다.** 배포와 테스트에는 Rust 가 없어
  지은 파일을 그대로 씁니다. 엔진의 Rust 시험은 `cd packages/higgs/engine && cargo test --workspace` 입니다.
- ⚠ **엔진은 계산만 합니다.** 파일 · 네트워크 · 시계 · 난수에 닿지 않고, 저장과 권한은 TypeScript 쪽이 맡습니다. 누가 어느 공간을 읽고 쓰는지는
  여기서 정하지 않고 `@os-playground/agents` 의 `canRead` · `canWrite` 가 정합니다.
- ⚠ **조각을 자르는 값(`ChunkParams::DEFAULT`)과 commit 이름을 짓는 글(`tree.ts` 의 `commitId`)은 고정입니다.** 바꾸면 이미 저장한 이름과 중복 제거가 모두 어긋납니다.
- ⚠ **조각 표는 드라이브를 가리지 않습니다.** 그래서 `read` 는 세션의 base 에 그 해시로 있는 파일만, `commit` 은 그 세션의 `put` 이 만든 변경만 받습니다. 이 둘을 풀면 해시를 아는 쪽이 남의 드라이브 바이트를 읽거나 붙입니다.
- ⚠ **head 는 비교 후 교체로만 옮기고, 세션 하나에 commit 하나는 `higgs.commit.session` 의 고유 제약이 지킵니다.** 합치지 못하면 내 commit 은 따로 남고 main 은 그대로입니다.
- 보호 경로와 제안(`requested`) · 조직 · 서비스 키 · 토큰 · 웹훅 · 감사는 걷은 서버의 것이라 두지 않습니다. 권한은 커널이 os 의 공간 권한으로 정합니다.
