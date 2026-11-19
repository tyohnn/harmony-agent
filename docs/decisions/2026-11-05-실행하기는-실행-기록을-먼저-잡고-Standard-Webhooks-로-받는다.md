# 실행하기는 실행을 먼저 잡고, 웹훅은 Standard Webhooks 로 받는다

- 날짜: 2026-11-05
- 근거: 8단계(실행하기) 계획, Managed Agents 의 예약 배포 문서(`platform.claude.com/docs/en/managed-agents/scheduled-deployments`)와
  웹훅 문서, 리드의 조율(「들어오는 웹훅은 Standard Webhooks 로 받고, 이벤트를 배포로 보내는 길은 인증과 따로 둔다」)
- 자리: `packages/agents/src/cron.ts` · `deployment.ts` · `packages/kernel/src/wake.ts` · `hooks.ts` · `outbound.ts` ·
  `supabase/migrations/20261105100200_deployment_wake.sql` · `apps/shell/src/app/api/deployments/**`
- 상태: 일정과 들어오는 웹훅은 배포가 아니라 프로젝트의 트리거가 갖는다(2026-11-18, 일부 대체됨 →
  [하모니가 프로젝트를 돌리고 대화의 주체는 사람 한 명이다](2026-11-17-하모니가-프로젝트를-돌리고-대화의-주체는-사람-한-명이다.md) 4번).
  「실행 한 줄을 먼저 잡는다」와 Standard Webhooks 는 그대로이고, 프로젝트의 줄은 `project_trigger_run` 이 잡는다.

## 무엇을 정했나

사람이 호출하지 않아도 배포가 세션을 연다. 실행하는 것은 셋이고 모두 같은 길을 지난다.

| 실행하는 것 | 언제 | 말 | 밖으로 알리나 |
|---|---|---|---|
| 일정(`schedule`) | 다섯 칸 cron 이 그 시간대의 벽시계와 맞을 때 | 초기 메시지 | `deployment_run.started` · `succeeded` · `failed` |
| 웹훅(`webhook`) | 서명이 맞는 요청이 올 때 | 본문의 `message`, 없으면 초기 메시지. 본문은 파일로 붙인다 | 위와 같다 |
| 수동(`manual`) | 「지금 실행」 | 초기 메시지 | 알리지 않는다(Managed Agents 와 같다) |

모양은 Managed Agents 의 예약 배포를 그대로 빌린다. 상태는 `active` · `paused` · `archived` 이고, 멈추면 `paused_reason` 이 남으며,
보관은 끝이다. 멈춰도 「지금 실행」은 된다. 실행할 때마다 실행(`deployment_run`) 한 줄이 서고, 그 줄은 무엇이 실행했는지와 연 세션의
번호나 오류를 적는다. 실행은 세션이 끝났을 때가 아니라 **세션을 열었는지로 끝난다**. 세션이 끝났는지는 그 세션의 이벤트가 말한다.

## 실행을 먼저 잡는다

실행하기는 「실행을 잡는다 → 세션을 열거나 잇는다 → 실행을 끝낸다」 턴이다. DB 가 같은 배포의 같은 예약 시각과 같은 웹훅 이벤트
번호를 한 번만 받으므로(Postgres 는 부분 유일 색인, 메모리 DB 는 같은 규칙), 실행하는 쪽이 둘이어도 세션은 하나만 선다.

- `next dev` 가 모듈을 다시 읽거나 서버 둘이 같은 Postgres 를 보면 시계가 둘이 된다. 세션을 먼저 열고 기록하면 둘 다 연다.
- 보낸 쪽은 실패하면 같은 `webhook-id` 로 다시 보낸다(Standard Webhooks). 다시 온 요청은 실행을 잡지 않고 성공(`200 · duplicate`)으로
  답해 더 보내지 않게 한다.

지난 실행은 몰아서 실행하지 않는다. 시계는 「`(앞 끝, now]` 안의 마지막 예약 시각 하나」만 선택하고, 앞 끝은 고용한 때 · 상태를 바꾼 때 ·
`now - 90초` 가운데 늦은 것이다. 그래서 서버가 한 시간 꺼져 있다 켜져도 한 번에 몰려 실행되지 않고, 되살린 배포는 그다음 시각부터 실행된다.
Managed Agents 의 「Missed triggers are not backfilled」와 같다. 일정이 실행했는데 초기 메시지가 없으면 실패한 실행을 남기고 그 오류를
이유로 배포를 멈춘다(Managed Agents 의 자동 일시 중지). 웹훅의 실패는 보내는 쪽이 고칠 수 있어 멈추지 않는다.

## cron 은 Intl 로 직접 맞춘다

라이브러리를 들이지 않고 `Intl.DateTimeFormat` 으로 그 시간대의 벽시계를 읽는다. UTC 로 분을 걸으며 그 순간의 벽시계가 cron 과
맞는지 보면, Managed Agents 문서의 서머타임 규칙(봄에 없는 시각은 실행되지 않고 가을에 두 번 오는 시각은 두 번 실행된다)이 저절로 선다.
맞지 않는 날 · 시 · 분은 한 번에 건너뛰어 몇 해를 걸어도 수천 걸음 안에 끝난다. 도메인 패키지는 `effect` 밖의 런타임 의존을 두지 않는
규약이라 라이브러리를 들이려면 이유가 커야 하는데, 다섯 칸 POSIX cron 은 주석을 합쳐 300줄이면 충분했다.

## 웹훅은 Standard Webhooks 로 받는다

배포마다 `whsec_<32바이트 base64>` 비밀 하나를 두고, 머리 셋(`webhook-id` · `webhook-timestamp` · `webhook-signature`)으로 서명한
요청만 받는다. 서명은 `v1,<base64(HMAC-SHA256(비밀의 바이트, "번호.시각.본문"))>` 이고, 5분 밖의 시각은 받지 않으며, 견주기는 시간이
일정하다. 사람이 고안한 머리 하나(`x-signature` 등) 대신 이 모양을 선택한 이유는 둘이다.

- Managed Agents 가 내보내는 웹훅이 이 모양이다. 같은 도구(`standardwebhooks`, SDK 의 `unwrap()`)로 서명해 보낼 수 있다.
- ChatGPT 의 MCP Events(MCP 2026-07-28 초안)가 이 모양으로 이벤트를 보낸다. 호스트가 콜백 주소와 서명 비밀로 구독하면 MCP 서버가
  Standard Webhooks 로 서명해 보낸다. 뒤에 이 창이 설치한 앱의 MCP Events 를 구독하면 같은 확인을 쓴다.

없는 배포 · 비밀을 만들지 않은 배포 · 틀린 서명은 모두 같은 거절(401)로 답해, 밖에서 어느 배포가 있는지 알 수 없게 한다. 서명은
받은 바이트 그대로 잰다. 비밀은 배포의 칸에 싣지 않고 따로 둔다(`deployment_secret`). 배포 목록을 읽는 화면에 비밀이 흘러가지 않게,
사람이 「비밀 보기」를 누를 때만 읽고 없으면 그때 만든다.

## 이벤트를 배포로 보내는 길은 인증과 나눈다

`receiveHook` 은 서명만 확인하고, 그 뒤의 일(어느 배포 · 새 세션인지 마지막 세션을 잇는지 · 웹훅 실행을 남기기)은 `wakeByEvent` 가
맡는다. MCP Events 를 받는 길은 구독과 인증만 따로 짓고, 이벤트를 배포에 짝지은 뒤 같은 함수를 호출한다. 이번에는 `events/subscribe` 를
짓지 않았다.

## 밖으로 알리는 이벤트

배포의 상태가 바뀌거나 일정 · 웹훅이 실행한 실행이 시작하고 끝나면 Managed Agents 웹훅의 이름과 봉투로 이벤트 하나를 낸다
(`{ type: "event", id, created_at, data: { type, id, tenant_id } }`). 커널은 갈고리(`onDeploymentEvent`)만 두고 보내지 않는다. 앱에
웹훅을 보내는 일은 7단계의 앱 웹훅 발신이 이 갈고리를 듣는다.

## 시계는 로컬과 배포에서 다르다

로컬에서는 창의 `instrumentation.ts` 가 서버 안에서 30초마다 `tick` 을 호출한다. 배포한 서버(Vercel)는 요청이 없으면 함수가 잠들어
시계가 서지 않으므로, Vercel Cron 이 매분 `tick` 을 호출하는 창구를 두거나 Workflow 가 잠들었다 깨는 길로 바꾼다(10c-3 에서 Cron 창구를
세웠다, 아래 「배포한 서버의 시계」). 어느 쪽이든 실행을
먼저 잡으므로 둘이 함께 호출해도 세션은 하나다. Managed Agents 는 실행에 간격의 15%(5초~9분)만큼 흔들림(jitter)을 두지만 우리는 두지 않았다.

## 배포한 서버의 시계(10c-3)

Vercel Cron 이 매분 호출하는 창구 `GET /api/cron/tick`(`apps/shell/src/app/api/cron/tick/route.ts`)을 두고, `apps/shell/vercel.json` 에
`* * * * *` 로 적었다. 창구는 커널의 시계 한 번(`tickClock`: 배포의 일정 → 채널의 하루)을 호출하고 이번에 잡은 실행의 수를 돌려준다. 근거는
Vercel 문서(`docs/findings.md` 「10c-3」)와 `packages/kernel/src/scheduler.test.ts` · `apps/shell/e2e/cron.spec.ts` 다.

- **문은 `CRON_SECRET` 하나다.** Vercel 은 프로젝트의 환경 변수 `CRON_SECRET` 을 `Authorization: Bearer <값>` 으로 실어 보낸다. 창구는 두 글을
  SHA-256 으로 같은 길이로 만든 뒤 시간이 일정하게 견주고, 틀리거나 서버에 비밀이 없거나 비었으면 늘 401 이다. 열어 둔 채로 두지 않는다.
- **로컬의 30초 시계와 함께 실행돼도 세션은 하나다.** Vercel 문서는 부름이 빠지거나 같은 분에 두 번 올 수 있으니 멱등으로 지으라고 한다. 위
  「실행을 먼저 잡는다」가 그 멱등이라 잠금을 따로 두지 않았다. 둘이 같은 때 호출해도 같은 예약 시각 · 같은 이벤트 번호의 실행은 하나다.
- **Hobby 플랜에서는 매분 일정이 실행되지 않는다.** Hobby 의 cron 은 하루 한 번이고 정한 시의 한 시간 안 아무 때나 호출하며, 그보다 잦은 식은 배포가
  실패한다. Pro · Enterprise 는 매분이고 그 분 안에 호출한다. 시계는 90초 유예 안의 마지막 시각만 실행하므로 매분 호출해야 하고, 그래서 이 창은 Pro
  이상을 전제한다. Hobby 에 올리면 Workflow 로 잠들었다 깨는 길을 다시 본다.
- Workflow 대신 Cron 을 선택한 이유는 창구 하나와 설정 한 줄로 끝나고, 실행을 먼저 잡는 DB 가 이미 두 번 부름을 견디기 때문이다.

## 아직 하지 않은 것

- 실행 이벤트를 앱에 보내기(7단계와 합칠 때). 세션이 끝난 것을 알리는 `session.status_idled` 같은 세션 이벤트는 7단계의 발신이 맡는다.
- 여러 테넌트의 일정. 로그인이 들어오기 전이라 시계는 이 창의 테넌트 하나만 본다.
- 일정 · 초기 메시지 · 예산을 배포를 만든 뒤에 고치는 일(Managed Agents 의 `update`). 지금은 웹훅이 이을 곳만 고친다.
- 비밀을 저장할 때 감싸기(암호화). 지금은 평문이고 RLS 가 모두 거절이라 서버만 읽는다.
