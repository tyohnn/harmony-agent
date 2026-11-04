# CI 와 Vercel 빌드

루트 `CLAUDE.md` 「개발 과정」 3단계의 자세한 것입니다. PR 전의 게이트는 로컬의 `npm run pr:check` 이고, CI 는 그 가운데
빠르고 믿을 만한 칸을 PR 마다 한 번 더 돌립니다. **e2e 는 CI 에 없으므로 push 전의 게이트는 `pr:check` 입니다.**

## PR 마다 도는 것

`.github/workflows/check.yml` 의 `check` 잡이 PR 과 `main` push 마다 돕니다. 한 잡이고 차례는 typecheck · lint · 저장소 스크립트
시험(`npm run test:scripts`) · `turbo test` · `turbo build` 입니다. 불변식 인용 · 주석 · 마이그레이션 번호 · 의존 방향 · 모듈 ·
파일 길이 · 두 테넌트 장면 · CLAUDE.md 줄 수 검사는 `@os-playground/shared` 의 test 가, 토큰 스캔은 `@os-playground/ui` 의 test 가 함께 돌립니다.
머지를 막으려면 `main` 의 브랜치 보호에서 `check` 를 필수 검사로 지정합니다.

- 계약 테스트를 위해 도커 Supabase 의 **컨테이너 셋**(db · gotrue · kong)을 띄웁니다. `adapters-postgres` 는 DB 에 직결하고
  `adapters-storage` 는 Auth 의 공개 설정을 HTTP 로 읽으며, 밖에 열린 포트가 kong 하나라서 kong 이 함께 필요합니다.
- **스택에 붙는 검사가 모두 turbo 캐시에 있으면 스택을 띄우지 않습니다**(`.github/scripts/needs-supabase.mjs`). 스택에 붙는 검사를
  다른 패키지에 새로 만들면 그 스크립트의 목록에 더합니다.
- ⚠ **plain Postgres 컨테이너로 바꾸지 않습니다.** 마이그레이션이 `service_role` 에 GRANT 를 주고 시드가 `auth.users` 에 행을 넣어서,
  그 부트스트랩을 흉내 낸 사본이 어긋나는 날 계약 테스트가 거짓으로 초록이 됩니다.
- **turbo 캐시를 실행 사이에 이어 씁니다.** 저장 전에 이번 실행이 쓰지 않은 해시를 지우는 까닭은
  `.github/scripts/prune-turbo-cache.mjs` 의 머리말에 있습니다.
- ⚠ **검사가 자기 패키지 밖의 파일을 읽으면 그 패키지의 `turbo.json` 에 `inputs` 로 적습니다.** turbo 는 `package.json` 의
  의존만 보므로, 적지 않으면 그 파일을 고친 PR 에서 검사가 돌지 않고 이전 결과로 초록이 됩니다. `apps/**` 처럼 넓게 적지
  않고 검사가 읽는 폴더만 적습니다. 명시한 글롭은 `.gitignore` 를 따르지 않아서 `tsbuildinfo` 와 `.env.local` 까지 해시에 들어갑니다.
- `modules` 잡(원본에만 있다)은 `create.sh --with <모듈>` 의 조합마다 저장소를 찍어 typecheck · test · build 를 돌립니다.

## 비용을 줄여야 할 때

Actions 분이 모자라면 `check.yml` 의 `on` 을 `workflow_dispatch` 하나로 바꿔 수동 실행만 받게 하고, 그 자리는 `pr:check` 가 대신합니다.
⚠ **그날 브랜치 보호의 필수 검사 목록에서도 `check` 를 뺍니다.** 빼지 않으면 모든 PR 이 막힙니다.

## Vercel 빌드를 건너뛰는 법

- 앱마다 `vercel.json` 의 `ignoreCommand` 가 `scripts/vercel-ignore-build.sh <패키지>` 를 부릅니다. 길이는 256자를 넘지 않습니다
  (넘으면 Vercel 이 빌드 전에 배포를 실패로 적습니다).
- **`main` 이 아닌 브랜치는 빌드하지 않습니다.** 기능 브랜치의 프리뷰는 DB 가 붙지 않아 확인에 쓸 수 없고, 빌드가 되는지는
  `pr:check` 가 로컬에서 봅니다. 특정 PR 의 프리뷰가 필요하면 Vercel 에서 그 배포만 손으로 다시 돌립니다. 같은 커밋의 재배포는
  브랜치 판정보다 먼저 걸러 빌드합니다.
- `main` 에서는 `turbo query affected` 가 build 입력이 바뀐 앱만 빌드합니다. 자세한 판정은 스크립트 머리말에 있습니다.

| 상황 | 일어나는 일 | 대응 |
|---|---|---|
| 기준 커밋을 못 찾음 | 「모르면 빌드한다」로 빌드 | 정상 |
| env 만 바꾸고 재배포 | 같은 커밋이라 빌드 | 정상(일부러 부른 재배포는 건너뛰지 않는다) |
| 모노레포 밖의 파일을 읽는 앱 | 영향이 없다고 판정해 건너뜀 | 그 앱의 build `inputs` 에 그 파일을 적는다 |

## 브랜치

기능 브랜치에서 `main` 으로 초안 PR 을 엽니다. 통합 브랜치(dogfood · staging)는 두지 않았습니다. 통합 브랜치는 자기 DB 와 주소를
가져야 쓸모가 있는데, 스캐폴드에는 운영 환경이 없습니다. 복제한 제품이 운영 DB 와 따로 시험 DB · 주소를 갖게 되면 그날 통합
브랜치를 세우고, PR 의 base 와 이 절과 `pr:check` 의 기준 브랜치(`scripts/pr-check.config.mjs`)를 함께 바꿉니다.

## 배포 확인

배포가 반영됐는지는 목록 조회 한 번으로 봅니다. 기다려야 하면 최대 3분까지만 기다리고, 그때도 반영되지 않았으면 멈추고 사람에게
알립니다. ❌ 끝나는 조건이 없는 반복 명령(`while true; do … sleep`)으로 기다리지 않습니다.

## 사람이 하는 일

에이전트는 아래를 하지 않습니다. 필요하면 사람에게 무엇을 어디서 할지 알리고, 할 수 있는 나머지 일을 이어 갑니다.

| 일 | 어디서 | 언제 |
|---|---|---|
| PR 머지 | GitHub | 사람이 확인한 뒤(「개발 과정」 5단계) |
| 운영 환경변수 · 비밀값 넣기와 돌리기 | Vercel · Supabase | 키가 생기거나 바뀔 때 |
| 운영 DB 에 쓰기(마이그레이션 적용 · 데이터 고치기) | Supabase | 마이그레이션 PR 이 머지된 뒤 |
| 운영 배포 · 되돌리기 | Vercel | 머지 뒤 |
| `main` 브랜치 보호와 필수 검사(`check`) | GitHub 저장소 설정 | 원격을 세운 날 |
| 저장소 보안 설정(Dependabot 알림 · 비밀 스캔 · push 보호 · 코드 스캔) | GitHub 저장소 설정 | 원격을 세운 날 |
| PostHog 토큰 넣기와 오류 · cron 알림 걸기(아래) | Vercel · PostHog | 첫 배포 전 |
| 운영 DB 의 PITR 켜기와 복원 연습 | Supabase | 실제 사용자가 들어오기 전, 그 뒤로 분기마다 한 번 |
| 리허설이 쓸 원격 projectRef 적기 | `scripts/pr-check.config.mjs` 의 `rehearsal` | 가린 데이터의 원격이 선 날 |
| 주간 의존성 점검 예약 | Claude Code 의 예약 작업(아래) | 원격을 세운 날 |

**주간 의존성 점검.** 매주 정해진 때에 에이전트 작업이 돌게 예약합니다. 작업은 새 버전과 취약점(`npm outdated` · `npm audit`)을
찾아 패키지 묶음마다 작은 초안 PR 로 올리고 머지는 하지 않습니다. 버전은 범위 기호 없이 고정되어 있으므로(`.nvmrc` · `engines`
· 정확한 버전), 올리는 일은 이 PR 로만 일어납니다. 올릴 것이 없으면 「올릴 것 없음」만 남깁니다.

**PostHog 의 오류 · cron 알림.** 토큰을 넣는 날 PostHog 프로젝트에서 셋을 겁니다. 코드는 이벤트를 남기기만 하고 울리는 일은
이 설정이 합니다(`docs/architecture.md` 「감시」).

1. 오류 추적의 새 이슈 알림을 슬랙(또는 메일)로 잇습니다.
2. **빠진 cron.** `cron_checkin` 이벤트를 `monitor` 마다 나눈 추세 그림에서 `status = ok` 만 세고, 그 cron 의 일정 한 바퀴에
   여유를 더한 기간(하루에 한 번이면 하루 + 1시간) 동안 1건 미만이면 울리는 알림을 겁니다. 일정은 이벤트의 `schedule` 에
   있습니다.
3. **실패한 cron.** 같은 이벤트에서 `status = error` 가 1건 이상이면 울리는 알림을 겁니다.

cron 의 일정을 바꾸면(`vercel.json`) 2번 알림의 기간도 함께 고칩니다. PostHog 는 일정을 모르므로 이 둘이 어긋나면 늦게 울리거나
잘못 울립니다.
