# higgs

프로젝트 공간의 드라이브 Higgs 입니다. 따로 띄우던 Higgs 서버(tyohnn/higgs)를 걷고, 엔진과 저장을 이 패키지 한 곳에 묶었습니다.
커널이 서버 안에서 바로 부르고, 표는 하모니 Supabase 의 `higgs` 스키마에 os-playground 마이그레이션으로 둡니다.

| 자리 | 맡는 것 |
|---|---|
| `engine/` | Rust 엔진. `higgs-core`(경로 · tree · merge 판정 · 조각 자르기) · `higgs-formats`(CSV · JSONL · Markdown 합치기) · `higgs-hwp`(한글 문서 문단 합치기) · `higgs-wasm`(WASM 으로 내보내는 얇은 층) |
| `wasm/` | `engine/` 을 지은 결과물. 손으로 고치지 않는다 |
| `src/engine.ts` | WASM 을 부르는 진입점(`higgsEngine`): 조각의 끝 자리, 형식마다의 세 갈래 합치기 |

- ⚠ **엔진의 Rust 를 고치면 `npm run build:engine -w @os-playground/higgs` 로 `wasm/` 을 다시 짓고 함께 커밋합니다.** CI 에는 Rust 가 없어
  지은 파일을 그대로 씁니다. 엔진의 Rust 시험은 `cd packages/higgs/engine && cargo test --workspace` 입니다.
- ⚠ **엔진은 계산만 합니다.** 파일 · 네트워크 · 시계 · 난수에 닿지 않고, 저장과 권한은 TypeScript 쪽이 맡습니다. 누가 어느 공간을 읽고 쓰는지는
  여기서 정하지 않고 `@os-playground/agents` 의 `canRead` · `canWrite` 가 정합니다.
- ⚠ **조각 크기와 tree · commit 이름의 바이트 모양은 고정입니다**(`engine/crates/higgs-core/CLAUDE.md`). 바꾸면 이미 저장한 이름과 중복 제거가 모두 어긋납니다.
