# 오류는 Sentry 로 올리고 cron 은 체크인한다

| | |
|---|---|
| 날짜 | 2026-10-30 |
| 앱 | web · agent |
| 되돌리는 조건 | 오류 추적과 cron 감시를 한 자리에서 받는 다른 도구로 옮길 때입니다. 판정이 `packages/monitoring` 한 곳에 있으므로 그 패키지만 바꿉니다 |

## 무엇이 문제였나

이 체계를 먼저 쓴 저장소에는 어느 앱에도 오류 추적이 없었습니다. 실패는 대개 던지지 않고 `Effect.logError` 로 함수
로그에 남은 뒤 500 으로 끝났고, 그 로그를 누가 열어 보기 전에는 아무도 몰랐습니다. cron 은 더 조용했습니다. Vercel 의
cron 은 돌지 않아도 알리지 않아서, 미러가 사흘 멈춘 것을 아무도 몰랐습니다. 스캐폴드도 같은 틀(로그는 Effect, cron 은
Vercel)이라 같은 구멍이 있었습니다.

## 정한 것

1. **오류는 Sentry 로 올립니다.** web · agent 가 서버와 브라우저에서 Sentry 를 세웁니다(`instrumentation.ts` ·
   `instrumentation-client.ts`). 판정은 `packages/monitoring` 한 곳에 있고, 앱만 부르며 어느 도메인도 모릅니다.
2. **던지지 않은 실패도 올립니다.** `Effect.logError` 와 `logFatal` 이 남긴 줄을 콘솔에서 읽어 보고로 바꿉니다.
   `logWarning` 은 올리지 않습니다.
3. **cron 은 회차마다 Sentry Crons 에 체크인합니다.** 창구를 앱의 `@/lib/monitoredCron` 으로 감쌉니다. 정해진 때에 오지
   않으면 missed, 실패로 오면 error 이슈가 섭니다. 일정은 그 앱의 `vercel.json` 에서 읽습니다.
4. **새 cron 이나 새 앱이 감시 없이 서면 빨강입니다.** `packages/monitoring/src/coverage.test.ts` 가 잽니다.
5. **DSN 이 없으면 켜지 않습니다.** 켜는 일은 배포의 환경 변수 `NEXT_PUBLIC_SENTRY_DSN` 하나로 합니다. 로컬과 테스트는
   그대로입니다.
6. **보내기 전에 IP · 쿠키 · 남길 목록 밖의 머리글 · 메일 주소 · 전화번호를 지웁니다.**

## 왜 이렇게 했나

- **Sentry 를 골랐습니다.** 오류 추적과 cron 감시를 한 도구가 함께 하고, Next 16 의 `instrumentation.ts` 와
  `instrumentation-client.ts` 를 공식으로 받습니다. cron 감시를 따로 두면 알림이 오는 자리가 둘이 됩니다.
- **로그 다리를 Effect 가 아니라 콘솔에 붙였습니다.** 먼저 쓴 저장소에서 처음에는 Effect 의 기본 로거 묶음에 로거를
  더했는데, 배포 빌드에서 `instrumentation.ts` 와 라우트가 서로 다른 번들이라 Effect 도 둘이 읽혀 다리가 라우트에 닿지
  않았습니다. 콘솔은 프로세스에 하나입니다. 대신 Effect 기본 로거가 찍는 머리 모양에 기대므로, 그 모양은 테스트가 실제
  `Effect.logError` 를 돌려 잽니다.
- **비밀이 틀린 401 은 체크인하지 않습니다.** 남이 주소를 두드린 것을 ok 로 적으면 진짜 cron 이 빠진 날을 가리고,
  error 로 적으면 두드릴 때마다 이슈가 섭니다. 비밀은 `@/lib/cronSecret` 한 곳에서 견줍니다.
- **성능 추적은 끕니다.** 켜면 요청마다 이벤트가 생겨 요금이 요청 수를 따라갑니다. 필요해지면 표본률 하나로 켭니다.

## 하지 않은 것

- 소스맵을 올리는 빌드 설정(`withSentryConfig`)은 넣지 않았습니다. 빌드에 Sentry 토큰과 네트워크가 끼어들고,
  서버 쪽 스택은 지금도 파일과 줄이 보입니다. 화면 쪽 스택을 읽기 어려워지면 그때 더합니다.
- Sentry 의 알림을 슬랙에 잇는 일은 코드가 아니라 Sentry 프로젝트의 설정이라 사람이 합니다. DSN 을 넣는 날 함께 합니다.
