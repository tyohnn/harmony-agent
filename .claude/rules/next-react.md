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
  빌드가 실패하므로 `<Suspense>` 안쪽 자식으로 내립니다. 예외는 화면 언어(`app/[lang]`)를 쓰는 제품의 `params.lang` 하나입니다.
- ❌ 렌더 중 `new Date()` · `Date.now()` · `Math.random()` · `crypto.randomUUID()`. 값을 그리는 조각 안에서만 부르거나 포트로 받습니다.
- ❌ `use cache` 안에서 세션 읽기. 빌드는 통과하고 `next start` 에서 터집니다.
- ❌ 모듈 스코프에 요청별 상태(세션 · 토큰 · 사용자). 요청끼리 섞입니다.
- ❌ `forwardRef` · `useContext`. `ref` 는 일반 prop 이고 컨텍스트는 `use()` 로 읽습니다.

## 서버 액션

서버 액션은 공개 엔드포인트입니다. `"use server"` 파일은 관문 `appAction(...)` 을 지난 것만 내보내고, 로그인 전의 액션처럼
관문 밖에 둘 것은 `src/lib/actionBoundary.test.ts` 의 허용 목록에 까닭과 함께 올립니다. 순서는 파싱 → 인증 → 행 단위 판정 →
도메인 규칙 → 저장과 기록(바깥 발송은 봉투로)을 한 트랜잭션에 → 밖으로 알림입니다. 여섯 단계의 정본은 `docs/개발-방법론.md` 입니다.
