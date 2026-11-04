# 로컬에서 확인하기

루트 `CLAUDE.md` 「개발 과정」 3단계의 자세한 것입니다. 화면과 에이전트는 **로컬에서 확인합니다.** 기능 브랜치의 프리뷰는
빌드하지 않고(`scripts/vercel-ignore-build.sh`) DB 도 붙지 않으므로, 프리뷰로 확인하라고 사람에게 말하지 않습니다.

## 설치와 명령

```
npm install
npx turbo dev --filter=@os-playground/web     # 포트 3800. 개발 서버는 화면 확인과 사진에 쓰지 않는다
npx turbo dev --filter=@os-playground/agent   # 포트 3810
npx turbo typecheck
npx turbo lint
npx turbo test                           # 로컬 스택이 떠 있어야 통째로 초록이다
npx turbo build
npm run e2e -w @os-playground/web
npm run e2e -w @os-playground/agent
npm run test:scripts                     # 저장소 스크립트의 순수 판정(node --test)
npm run check:skeleton                   # 기다리는 얼굴과 채운 화면의 틀을 견준다
npm run pr:check                         # PR 전 점검. 루트 CLAUDE.md 「개발 과정」 3단계
```

## 로컬 스택

```
# 클라우드 개발 환경은 도커 데몬이 꺼진 채로 시작한다
dockerd > /tmp/dockerd.log 2>&1 &

supabase start -x realtime,imgproxy,mailpit,studio,edge-runtime,logflare,vector,supavisor,postgres-meta
cp apps/web/.env.example apps/web/.env.development.local
cp apps/agent/.env.example apps/agent/.env.development.local
```

- 포트는 **5442x** 입니다(API 54421 · DB 54422). 이웃 저장소의 대역은 루트 `CLAUDE.md` 「로컬 스택」의 목록이 정본입니다.
- `start` 가 마이그레이션과 시드를 함께 적용합니다. 시드를 다시 깔 때만 `supabase db reset` 을 부릅니다.
  ⚠ `--linked` 는 원격을 지우므로 쓰지 않습니다.
- 계약 테스트의 접속 문자열은 어댑터 패키지의 `vitest.config.ts` 가 로컬 기본값으로 깔아 둡니다. ⚠ 스택이 없으면 건너뛰지
  않고 실패합니다.
- 로컬 계정은 `supabase/seed.sql` 이 심고 비밀번호는 모두 `os-playground-local` 입니다. 전부 합성 계정입니다.

  | 계정 | 누구 | web | agent |
  |---|---|---|---|
  | `ops@example.test` | 운영팀 소유주 | ✅ | ✅ |
  | `kim@example.test` | 고객사 A 구성원 | ✅ | `/no-access` |
  | `lee@example.test` | 고객사 A 소유주 | ✅ | `/no-access` |
  | `park@example.test` | 고객사 B 소유주 | ✅ | `/no-access` |
  | `both@example.test` | 운영팀 + 고객사 A 겸직 | ✅ | ✅ |
  | `leaver@example.test` | 고객사 A 구성원. e2e 가 팀에서 내보냈다가 다시 초대한다 | ✅ 또는 `/no-access` | `/no-access` |
  | `cee@example.test` | 고객사 C 소유주. 쪽지가 없는 조직이라 홈 e2e 가 시작 점검표를 재고, 결제 e2e 가 웹훅으로 요금제를 바꾼다 | ✅ | `/no-access` |
  | `gone@example.test` | 나간 사람 | `/no-access` | `/no-access` |
  | `outsider@example.test` | 명부에 없는 사람 | `/no-access` | `/no-access` |


## 키 없이 도는 창구

바깥 서비스의 키가 없으면 앱은 연습 창구로 돕니다. 실물로 확인하는 절차는 각 줄이 가리키는 곳에 있습니다.

- ⚠ **로컬 계정 칸은 개발 서버에서만 섭니다.** 프로덕션 빌드에서 여는 길은 e2e 전용 `ALLOW_LOCAL_ACCOUNTS=1` 하나이고
  배포 환경변수에 넣지 않습니다(`src/lib/localAccounts.ts`).
- 게이트웨이 키가 없으면 agent 는 연습 모델로 돕니다(`AGENT_RUNNER=rehearsal`, `.env.example` 의 기본값). 실물 모델을 쓰려면
  `apps/agent/.env.local` 에 `AI_GATEWAY_API_KEY` 를 넣고 그 줄을 지웁니다. web 의 쪽지 요약도 같습니다(`SUMMARY_RUNNER=rehearsal`).
- PostHog 토큰(`NEXT_PUBLIC_POSTHOG_TOKEN`)이 없으면 감시 장치는 아무것도 보내지 않습니다(`docs/architecture.md` 「감시」).

## 고친 뒤에 돌리는 것

`pr:check` 가 아래를 모두 고르지만, 작업 중에는 바뀐 자리의 것만 빠르게 돌립니다.

| 고친 것 | 돌릴 것 |
|---|---|
| 코드 | `npx turbo typecheck lint --filter=<패키지>` |
| 테스트가 있는 패키지 | `npx turbo test --filter=<패키지>` |
| 워크스페이스의 의존 · 새 패키지 | `npm run check:dependencies -w @os-playground/shared`. 새 패키지는 그 스크립트의 `LAYER` 에 줄을 더하는 것이 첫 작업이다 |
| 모듈(결제 등)이나 코어 | `npm run check:modules -w @os-playground/shared`. 모듈의 코드 밖에서 잇는 자리를 새로 만들면 그 줄에 `scaffold:module <이름>` 을 달고 그 모듈의 `wiring.md` 에 적는다 |
| 주석 | `npm run check:comments -w @os-playground/shared`. 기계로 재는 셋(엠대시 · 명사형 종결 · 연결어미 종결)만 보므로 초록인 것과 지침을 지킨 것은 다르다 |
| `CLAUDE.md` · `.claude/rules/` | `npm run check:claude-md -w @os-playground/shared` |
| 어댑터 | 로컬 스택을 올리고 `npx turbo test --filter=@os-playground/adapters-postgres` |
| 화면 | 그 앱의 e2e. 프로덕션 서버 둘(닫힌 서버 · 로컬 계정이 열린 서버)을 띄운다 |

- ⚠ e2e 포트(3800 · 3801 · 3810 · 3811)에 개발 서버가 떠 있으면 먼저 내립니다. e2e 가 그 서버를 재면 스모크가 빨개집니다.
- ⚠ 페이지를 열기도 전에 브라우저를 띄우지 못하고 모두 실패하면 Playwright 가 찾는 브라우저 판이 설치된 판과 다른 것입니다.
  `PLAYWRIGHT_CHROMIUM_PATH` 로 설치된 실행 파일을 가리키고 다시 돌립니다.

## 무엇을 누르나

- **이번 변경과 바로 이어지는 동작만** 누릅니다. 간접적인 영향은 `pr:check` 가 돌리는 e2e(바뀐 화면에 닿는 스펙, 넓게 바뀌면 전체)가 봅니다.
- 무엇을 누를지는 이번 PR 의 테스트 이름에서 고릅니다. 여는 길(선택자)은 `apps/*/e2e/` 가 이미 알고 있습니다.
- 확인하다 깨진 것을 찾으면 로컬에서 고칩니다. 확인이 끝나기 전에는 push 하지 않고 사람에게 리뷰도 청하지 않습니다.

## 화면 사진

**화면이 바뀌는 PR 에는 사진을 붙입니다.** 본문의 「화면」 절에 무엇이 달라졌는지 보이는 사진을 겁니다. 스키마와 순수 층만
바꾸는 PR 에는 「없음」이라 적고 왜 없는지를 한 줄로 밝힙니다.

```
# 1. 스택을 올린다(위 「로컬 스택」)
# 2. 프로덕션 빌드로 짓는다
npx turbo build --filter=@os-playground/web
# 3. 로컬 계정 문을 연 프로덕션 서버를 띄운다. 값은 e2e 의 열린 서버와 같다(apps/web/playwright.config.ts)
cd apps/web && ALLOW_LOCAL_ACCOUNTS=1 \
  WEB_DATABASE_URL=postgresql://web_app:postgres@127.0.0.1:54422/postgres \
  NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54421 \
  NEXT_PUBLIC_SUPABASE_ANON_KEY=<.env.example 의 로컬 anon 키> \
  npx next start -p 3801
```

- ⚠ **`next dev` 로 찍지 않습니다.** 개발 서버는 프리페치와 오류 표시가 달라서 리뷰어가 보게 될 화면과 어긋납니다.
- ⚠ **빈 화면을 찍지 않습니다.** 그 PR 이 무엇을 바꿨는지 드러나는 상태를 Playwright 로 먼저 만들고 찍습니다.
- ⚠ **사진은 `assets/pr-screenshots` 브랜치에만 둡니다.** `main` 에도 작업 브랜치에도 합치지 않습니다. 본문은
  `https://github.com/<조직>/<저장소>/blob/assets/pr-screenshots/screenshots/<이름>.png?raw=1` 꼴로 링크를 겁니다. 갈아 끼울 때는
  같은 이름으로 덮습니다.
- **보이는 값이 합성 데이터라고 본문에 밝힙니다.** 전부 시드가 심은 것입니다.
- **찍은 사진은 대화에도 함께 보입니다.** PR 본문의 링크로 끝내지 않고, 화면 하나가 서면 그 자리에서 사용자에게 보냅니다.
- 클라우드 개발 환경은 미리 설치된 chromium 을 씁니다. `chromium.launch({ executablePath })` 에
  `/opt/pw-browsers/chromium-<빌드>/chrome-linux/chrome` 을 넘깁니다.
