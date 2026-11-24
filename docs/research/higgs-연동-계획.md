# Higgs 연동 계획(확인받을 묶음)

Harmony OS 의 드라이브 공간을 Higgs(에이전트용 공유 드라이브, `tyohnn/higgs`)에 두는 계획입니다. 이 문서는 `spec-by-test` 의 「확인받을 묶음」이고,
확인을 받으면 테스트 이름이 정본이 되며 이 문서는 지웁니다.

## 왜

지금의 자리 드라이브(`seat-drive.ts`)는 턴 앞에 공간을 통째로 받고, 턴 끝에 바뀐 파일을 하나씩 올리며, 그사이 원본이 바뀌었으면 「(에이전트 고침)」 사본을 남깁니다.
Higgs 는 그 자리에 세 가지를 줍니다.

- **turn 하나가 commit 하나가 됩니다.** 여러 파일의 변경이 함께 들어가거나 함께 멈추고, 이력이 남습니다.
- **그사이 바뀐 파일은 합칩니다.** 다른 파일이면 그대로 합치고, CSV 는 칸마다 합칩니다. 같은 자리를 다르게 고쳤을 때만 충돌로 알립니다. 사본이 쌓이지 않습니다.
- **필요한 만큼만 받습니다.** mount(FUSE)를 쓰면 큰 공간도 턴 앞에 통째로 받지 않습니다(2단계).

## 1단계의 범위

- **프로젝트 공간만** Higgs 에 둡니다. 공용 · 에이전트 공간, 공유(`shared/`)는 지금 그대로입니다.
- **새로 연 프로젝트부터** 입니다. 배포에 `HIGGS_URL` · `HIGGS_SERVICE_KEY` 가 있으면 새 프로젝트의 공간을 Higgs 에 둡니다. 옛 공간은 옮기지 않습니다.
- 자리의 디스크는 지금처럼 복사 방식(`higgs pull` · `higgs commit`)입니다. mount 는 2단계입니다(샌드박스의 FUSE 는 root 와 `allow_other` 가 있어야 합니다).

## 가정(하나씩 확인받을 것)

| 번호 | 가정 | 다른 길 |
|---|---|---|
| A | Higgs 에 둔 공간은 **Higgs 가 원본**입니다. Harmony 의 드라이브 표에는 그 공간의 줄을 두지 않고, 드라이브 API(`drive.ts`)가 그 공간의 읽기 · 쓰기 · 내력을 Higgs 로 넘깁니다 | 두 곳에 함께 쓴다(어긋나면 어느 쪽이 맞는지 정할 수 없다) |
| B | Higgs 의 조직은 **Harmony 배포 하나**이고, 드라이브 이름은 `<조직 번호>/<공간 번호>` 입니다. 조직을 가르는 것은 Harmony 의 판정과 드라이브 이름입니다 | Harmony 조직마다 Higgs 서비스 키(키 관리가 조직 수만큼 는다) |
| C | 세션의 Higgs 토큰은 **그 세션이 그 공간에 쓸 수 있으면 `read_write`, 아니면 `read`** 입니다. 판정은 지금의 드라이브 판정(`canWrite` · 청중보다 넓음 · 보기만 하는 사람)을 그대로 지납니다 | 토큰에 경로마다 다른 권한(Higgs 에 새 기능) |
| D | 프로젝트의 `memory/MEMORY.md` 는 **Higgs 의 보호 경로**로 둡니다. 코디네이터(하모니)가 아닌 에이전트가 고치면 변경 요청이 되고, 코디네이터의 토큰은 보호 경로에 바로 씁니다 | MEMORY.md 를 Higgs 밖에 둔다(공간 하나가 두 곳에 나뉜다) |
| E | 충돌이면 사본을 남기지 않고 **`drive.synced` 에 「합치지 못한 파일」로 알립니다.** 에이전트의 변경은 Higgs 의 그 commit 에 남고, 사람이 화면에서 고르거나 다음 턴이 다시 고칩니다 | 지금처럼 사본을 남긴다(사본이 쌓이는 문제가 그대로) |
| F | Higgs 토큰은 **턴마다 새로 받아 실행기의 환경으로 줍니다.** 그 턴의 범위 안에서만 쓰이고 길어야 그 턴의 길이입니다. 모델이 셸로 읽어도 이미 고칠 수 있는 파일 밖으로는 닿지 않습니다 | 실행기 대신 서버가 받아 주고 올리기(실행기가 큰 파일을 서버를 거쳐 나른다) |

D 를 위해 Higgs 에 하나가 더 들어갑니다. **토큰에 「보호 경로에 바로 쓰기」를 싣는 것**(host 가 서비스 키로 세션을 열 때만 정한다)입니다.

## 테스트 이름

### 도메인(`packages/agents`)

- `it("Higgs 공간은 세션이 쓸 수 있을 때만 read_write 토큰을 받고, 청중보다 넓거나 보기만 하면 read 다 - 지금의 드라이브 쓰기 판정을 그대로 지난다")`
- `it("다른 조직의 공간 번호로는 Higgs 드라이브 이름을 짓지 않는다 - 드라이브 이름의 조직 칸이 조직을 가른다")`
- `it("코디네이터가 아닌 에이전트의 토큰은 보호 경로에 바로 쓰지 못한다")`

### 커널(`packages/kernel`)

- `it("Higgs 를 켠 배포에서 새로 연 프로젝트의 공간은 Higgs 에 서고, 옛 공간은 그대로다")`
- `it("Higgs 공간의 drive.read · drive.list · drive.history 는 Higgs 의 tree 와 log 를 그 세션의 범위로 읽는다")`
- `it("Higgs 공간의 drive.write 는 commit 하나가 되고, 그사이 다른 파일이 바뀌었으면 합쳐 들어간다")`
- `it("Higgs 공간의 턴은 턴 앞에 끌어오고 턴 끝에 commit 하며, 충돌이면 사본 없이 drive.synced 의 합치지 못한 파일로 알린다")`
- `it("MEMORY.md 를 고친 구성원 에이전트의 턴은 변경 요청이 되고, 코디네이터의 턴은 바로 들어간다")`
- `it("Higgs 가 닿지 않으면 턴은 실행되고 드라이브는 맞추지 못했다고 알린다 - 드라이브 때문에 대화가 멈추지 않는다")`
- `it("Higgs 토큰은 서버 기록 · 녹화 · 이벤트에 남지 않는다")`

### 실행기(`packages/kernel/src/runner`)

- `it("명세의 Higgs 자리는 턴 앞에 끌어오고 end 앞에 commit 하며 결과를 drive.changed 대신 higgs.committed 로 알린다")`
- `it("Higgs 토큰은 실행기 프로세스의 환경으로만 받고 명세 · 녹화에 적지 않는다")`

### e2e(`apps/shell`)

- `it("프로젝트 공간의 파일을 두 에이전트가 다른 줄을 고치면 두 변경이 함께 남고 사본이 생기지 않는다")`

## 공개 인터페이스

| 이름 | 자리 | 무엇 |
|---|---|---|
| `HiggsSpaces` 포트 | `packages/kernel/src/higgs.ts` | `openSession(space, access, author)` · `tree` · `read` · `commit` · `log` · `requests` · `approve` · `reject`. 구현은 `@harmony/higgs` SDK |
| `SpecDrive.higgs` | `runner/spec.ts` | `{ folder, url }`. 토큰은 명세에 싣지 않고 실행기의 환경(`HIGGS_TOKEN`)으로 준다 |
| `higgsAccess` | `packages/agents` | 세션 · 공간 → `read` · `read_write` · `none`. 지금의 드라이브 쓰기 판정을 부른다 |

## 불변식

- 새로: `INV-AGENT-xx` Higgs 토큰의 범위는 그 세션의 드라이브 판정보다 넓지 않다.
- 걷는 것 없음.

## 스키마

- `os.space` 에 `backend text not null default 'native'` 를 더합니다(`native` · `higgs`). RLS 는 지금처럼 모두 거절입니다(`anon` · `authenticated` 에 주지 않는다).
- Higgs 쪽 스키마는 Higgs 저장소의 `migrations/` 가 맡습니다.

## 2단계 이후

- 자리의 디스크를 mount 로 바꾸기(샌드박스에 `fuse3` · root mount · `allow_other`).
- 에이전트 · 공용 공간과 공유를 Higgs 로 옮기기, 옛 공간 옮기기.
- 프로젝트 화면의 「변경 요청」 탭(승인 · 거절)과 commit 이력.
