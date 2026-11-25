# Higgs 연동 계획(합의안)

Harmony OS 의 프로젝트 공간을 Higgs(에이전트용 공유 드라이브, `tyohnn/higgs`)에 두는 계획입니다. `spec-by-test` 의 「확인받을 묶음」이고,
테스트가 서면 테스트 이름이 정본이 되며 이 문서는 지웁니다.

이 안은 첫 안을 Fable 검수와 두 차례 토론으로 고친 것입니다. 사람이 정한 것은 B 하나입니다(2026-11-25). 나머지는 사람이
「검수받고 토론한 뒤 알아서 시작하라」고 맡겼습니다.

## 왜

지금의 드라이브는 파일마다 따로 올리고, 그사이 원본이 바뀌었으면 「(에이전트 고침)」 사본을 남깁니다. Higgs 는 이렇게 바꿉니다.

- **턴 하나가 commit 하나가 됩니다.** 여러 파일의 변경이 함께 들어가거나 함께 멈추고, 이력이 남습니다.
- **그사이 바뀐 파일은 합칩니다.** 다른 파일이면 그대로 합치고, CSV · JSONL · HWP 는 형식대로 합칩니다. Markdown 은 아직 파일 통째로 견주므로 같은 `.md` 를 함께 고치면 지금처럼 사본이 생깁니다.

## 정한 것

| | 정한 것 | 까닭 |
|---|---|---|
| A | **바이트와 이력은 Higgs, 색인 · 공유 · 판정은 Harmony 입니다.** `drive_file` · `drive_file_version` 의 줄은 Higgs main 에서 만든 색인이고, 버전 줄에 commit 번호와 해시를 적습니다. 쓰는 문은 `drive.ts` 하나입니다 | 공유의 외래 키 · 버전 번호 · 메모리 정리기 · 브리핑이 줄을 씁니다. 줄을 없애면 그 기능이 모두 깨집니다 |
| A1 | 색인은 **head tree 와 색인을 견주어** 맞춥니다. 멱등이고, 공간마다 `indexed_commit` 을 비교 후 교체로 바꿉니다. 경로로 upsert 하고 지워진 파일만 줄을 뺍니다 | commit 뒤 색인 전에 서버가 죽어도 같은 함수로 낫습니다. 줄을 지우고 새로 넣으면 `file_id` 가 바뀌어 공유가 cascade 로 지워집니다 |
| A2 | 옛 버전은 그 버전 줄의 commit 에 **읽기 세션을 열어** 읽습니다 | Higgs 는 토큰의 base tree 에서 닿는 조각만 줍니다 |
| B | **Higgs 조직 하나가 Harmony 배포 하나입니다**(2026-11-25 사용자 결정). 드라이브 이름은 `<배포 머리><조직 번호>:<프로젝트 번호>` 이고, 서버의 값(`tenantId` · 프로젝트 줄)으로 짓기만 하며 입력에서 풀어 읽지 않습니다 | 회사 사이는 Harmony 가 지금도 서버 로직으로 가릅니다. 로컬 · 미리 보기 · 프로덕션이 같은 Higgs 를 써도 겹치지 않게 배포 머리를 붙입니다 |
| C | 세션의 Higgs 접근은 **쓸 수 있으면 `read_write`, 볼 수 있으면 `read`, 아니면 `none`** 입니다. 판정은 지금의 드라이브 판정을 그대로 지납니다. `none` 이면 디스크에서 지웁니다 | 판정을 한 곳에 둡니다 |
| D | **1단계에서는 보호 경로를 쓰지 않습니다.** `MEMORY.md` · `PROFILE.md` 는 지금처럼 commit 앞에서 판정해 뺍니다 | 보호 경로는 commit 전체를 변경 요청으로 묶는데, 승인 화면은 2단계입니다 |
| E | **충돌한 파일만 사본이 되고 나머지는 들어갑니다.** 충돌이면 같은 base 로 세션을 다시 열어 충돌한 파일을 뺀 변경을 commit 하고, 충돌한 파일은 사본 경로로 함께 넣습니다 | 지금의 동작(`held` 의 `conflict`)을 지키고 이벤트 스키마를 바꾸지 않습니다 |
| F | **Higgs 토큰은 서버 밖으로 나가지 않습니다.** 실행기와 연결의 말(`drive.have` · `drive.changed`)은 그대로이고, 서버의 자리 드라이브가 판정한 뒤 commit 합니다 | 실행기의 환경은 모델의 셸도 읽습니다(`runner/CLAUDE.md` 의 비밀 금지). 실행기의 자기 보고는 믿지 않습니다 |
| G | 어느 쪽에 두는지는 **`os.project.drive_backend` 에 프로젝트를 만들 때 적고 바꾸지 않습니다.** 배포에 `HIGGS_URL` 이 있으면 `higgs` 입니다. 걷은 배포에서 `higgs` 프로젝트는 native 로 내려가지 않고 드라이브를 맞추지 못했다고 알립니다 | 공간은 첫 쓰기 때 섭니다. 내려가면 두 곳에 쓰입니다 |

## Higgs 쪽에 더할 것

- **지난 commit 에 세션 열기.** 세션 열기에 `base` 를 받습니다. main 에서 닿는 commit 이어야 합니다. host 를 모르는 일반 기능입니다(A2 · E).
- **SDK 의 토큰 메서드.** `tree` · 파일 읽기 · 조각 올리기 · `commit`. 조각은 서버의 최대 크기 아래로 잘라 올립니다.

## 테스트 이름

### Higgs

- `지난_commit_에_연_세션은_그_commit_의_tree_를_읽는다`
- `main_에서_닿지_않는_commit_으로는_세션을_열지_못한다`
- `지난_base_로_연_세션의_commit_은_그사이의_main_과_합쳐진다`

### 도메인(`packages/agents`)

- `Higgs 드라이브 이름은 배포 머리와 조직 번호와 프로젝트 번호로 짓는다 - 다른 조직의 프로젝트와 겹치지 않는다`
- `세션이 볼 수 없는 공간은 none 이다 - 거부와 부재를 구분하지 않는다`
- `청중보다 넓으면 read 이고 쓸 수 있으면 read_write 다`

### 커널(메모리 DB + 가짜 `HiggsSpaces`, `HIGGS_BIN` 이 있으면 진짜 서버로도)

- `Higgs 를 켠 배포에서 새로 만든 프로젝트는 higgs 이고, 옛 프로젝트는 native 그대로다`
- `턴의 바뀐 파일들은 commit 하나로 들어가고 색인의 버전이 오른다`
- `MEMORY.md 는 코디네이터가 아니면, PROFILE.md 는 어느 에이전트든 commit 에서 빠지고 나머지는 들어간다`
- `충돌한 파일만 사본이 되고 다른 파일은 들어간다`
- `디스크에서 지운 파일은 Higgs 에서 지워지지 않는다`
- `색인 맞추기는 두 번 불러도 같고, 공유한 파일의 file_id 를 바꾸지 않는다`
- `commit 뒤 색인 전에 멈췄으면 다음 맞추기가 따라잡는다`
- `옛 버전은 그 commit 에서 읽는다`
- `다른 조직의 프로젝트 번호로는 Higgs 세션이 열리지 않는다`
- `Higgs 가 닿지 않으면 턴은 끝나고 드라이브는 맞추지 못했다고 알린다`
- `HIGGS_URL 을 걷은 배포에서 higgs 프로젝트는 native 로 쓰지 않는다`
- `Higgs 토큰은 이벤트 · 명세 · 서버 기록 · 녹화에 없다`

### 실행기

- 바꾸지 않습니다. `real-order.test.ts` 가 그대로 초록이어야 합니다.

### e2e(`apps/shell`)

- `두 에이전트가 같은 CSV 의 다른 칸을 고치면 사본 없이 함께 남는다`

## 공개 인터페이스

| 이름 | 자리 | 무엇 |
|---|---|---|
| `HiggsSpaces` 포트 | `packages/kernel/src/higgs.ts` | `open(drive, access, { base? })` · `tree` · `read` · `commit` · `log`. 구현은 Higgs SDK, 시험은 가짜 |
| `higgsDriveName` | `packages/agents` | 배포 머리 · 조직 · 프로젝트 → 드라이브 이름 |
| `higgsAccess` | `packages/agents` | 세션 · 공간 → `read` · `read_write` · `none` |

## 불변식

- 새로: `INV-AGENT-01` Higgs 세션의 접근은 그 세션의 드라이브 판정보다 넓지 않다(`packages/agents/src/invariants.ts` 를 새로 엽니다).

## 스키마

- `os.project` 에 `drive_backend text not null default 'native'`(`native` · `higgs`)를 더합니다.
- `os.drive_space` 에 `indexed_commit text` 를, `os.drive_file_version` 에 `higgs_commit text` 와 `higgs_hash text` 를 더하고, 몸 검사에 셋째 갈래(Higgs)를 더합니다.
- RLS 는 지금처럼 모두 거절입니다. 파일 DB(`file-store.ts`)와 계약 테스트에도 같은 칸을 더합니다.

## 2단계 이후

- 자리의 디스크를 mount 로 바꾸고 토큰을 샌드박스에 주는 일(네트워크 정책 · 바이너리 · 묶음 해시).
- 보호 경로와 「변경 요청」 화면, 코디네이터 요청의 서버 승인.
- Markdown 의 줄 단위 합치기(Higgs 의 형식 엔진).
- 에이전트 · 공용 공간과 공유를 옮기고, 옛 공간을 옮기기.
