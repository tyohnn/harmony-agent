---
paths:
  - "apps/**/*.{ts,tsx}"
  - "packages/blocks/**/*.{ts,tsx}"
  - "packages/ui/**/*.{ts,tsx}"
---

# Next 16 · React 19 에서 하지 않는 것

앱과 화면 패키지의 코드를 고칠 때 읽힙니다. ESLint 가 막는 것(떠 있는 Promise · zod · 아이콘 직접 import · 라우트 설정 ·
`unstable_cache`)은 여기 다시 적지 않습니다(`eslint.config.mjs`).

- ❌ 레이아웃 · 페이지 최상단의 `await` 세션 · `cookies()` · `headers()` · `params` · `searchParams`. 라우트가 막혀
  빌드가 실패하므로 `<Suspense>` 안쪽 자식으로 내립니다.
- ❌ 렌더 중 `new Date()` · `Date.now()` · `Math.random()` · `crypto.randomUUID()`. 값을 그리는 조각 안에서만 호출하거나 포트로 받습니다.
- ❌ `use cache` 안에서 세션 읽기. 빌드는 통과하고 `next start` 에서 터집니다.
- ❌ 모듈 스코프에 요청별 상태(세션 · 토큰 · 사용자). 요청끼리 섞입니다.
  `"use client"` 모듈의 브라우저 탭 하나의 상태(다시 그리기를 모으는 시계 `components/screen/scheduleRefresh.ts`)는 요청별 상태가 아니라 둡니다. 서버가 읽는 모듈에는 두지 않습니다.
- ❌ `forwardRef` · `useContext`. `ref` 는 일반 prop 이고 컨텍스트는 `use()` 로 읽습니다.

## 창구

`app/api/**/route.ts` 는 공개 엔드포인트입니다. 사람이 호출하는 창구는 `asPerson`(세션 → 조직 소속)으로, 아직 조직이 없을 수 있는
경로는 `asSignedIn` 으로 감쌉니다. 사람의 쿠키 없이 들어오는 경로(웹훅 · 앱 이벤트 · 앱의 키 · 시계)은 감싸지 않고 DB 의 줄이나
서명한 키가 조직을 정합니다. 순서는 파싱 → 관문 → 커널의 판정 → 저장 → 밖으로 알림이고, 볼 수 없는 행은 404(부재)입니다.
