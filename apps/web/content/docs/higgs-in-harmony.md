Harmony OS 는 2026-11-26 부터 Higgs 를 서버 밖의 서비스로 부르지 않고, **엔진만 WASM 으로 지어** `packages/higgs` 에서 부릅니다. 저장은 같은 Postgres 의 `higgs` 스키마입니다.

## 가져온 것과 가져오지 않은 것

| 가져온 것 | 가져오지 않은 것 |
|---|---|
| 조각 자르기 · tree · 3-way merge | 조직 · 서비스 키 · 토큰 |
| CSV · JSONL · Markdown · HWP 합치기 | 웹훅 · 감사 |
| commit 과 조각 저장(`higgs` 스키마) | 보호 경로와 제안 |

권한은 커널이 `os` 의 공간 권한으로 정합니다. 토큰은 서버 밖으로 나가지 않습니다.

## 켜지는 때

> [!NOTE]
> Harmony 안의 Higgs 는 **Postgres DB 가 있을 때만** 켜집니다. 어느 쪽에 두는지는 프로젝트를 만들 때 `os.project.drive_backend` 에 적고 바꾸지 않습니다. 파일 DB(`.sessions/ledger`)로 띄운 로컬 개발은 바이트 저장소를 씁니다.

## 턴 끝의 commit

1. 턴을 열 때 base commit 을 고정합니다.
2. 에이전트는 자리의 디스크에서 평범하게 읽고 씁니다(`seat-drive.ts` 의 `pull`).
3. 턴 끝에 서버가 파일마다 드라이브 판정을 지난 것만 쓰기 세션에 넣습니다(`higgsAccess`: `read_write` · `read` · `none`).
4. commit 을 만들고 head 를 비교 후 교체로 옮깁니다. 지면 다시 읽어 합칩니다. **세션 하나에 commit 하나**는 DB 의 고유 제약이 지킵니다.
5. 합치지 못한 파일만 「(에이전트 이름 고침)」 사본이 되고 나머지는 들어갑니다.

## 코드의 자리

| 자리 | 무엇 |
|---|---|
| `packages/higgs` | 엔진(WASM)과 commit · 조각 저장을 한 곳에 묶은 어댑터 |
| `packages/kernel/src/higgs*.ts` | `higgsSpaces` · `higgsAccess` · `installHiggs` |
| `packages/kernel/src/testing/fake-higgs.ts` | 커널 시나리오용 시험 Higgs. 파일 단위 3-way 를 흉내 냅니다 |

> [!WARNING]
> 엔진의 Rust 를 고치면 `wasm/` 을 다시 짓고 **함께 커밋**합니다.

```bash
npm run build:engine -w @os-playground/higgs
```

진짜 세션 · 엔진 · 합치기는 `packages/higgs` 의 시험이 재고, 저장의 Postgres 구현은 그 패키지의 계약이 통합 층에서 잽니다.
