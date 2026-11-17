---
paths:
  - "apps/**/*.{tsx,css}"
  - "packages/blocks/**"
  - "packages/ui/**"
---

# 화면 규약

화면 코드를 고칠 때 읽힙니다.

- **`@os-playground/ui` 와 `@os-playground/blocks` 만 씁니다.** 화면은 블록으로 조립하고, 맞는 블록이 없을 때만 ui 프리미티브로
  짭니다. 같은 조합이 두 화면 이상에서 되풀이되면 블록 후보로 올립니다(`packages/blocks/CLAUDE.md`).
- ⚠ `packages/ui/src/components/**` 와 `packages/ui/src/blocks/**` 는 tyohnn 이 내려준 원본입니다. 손으로 고치지 않고 tyohnn 에서
  다시 받습니다(`docs/design-system/`). 아이콘은 `@os-playground/ui/icons` 의 의미 이름만 씁니다.
- ❌ 원시 색(`bg-blue-500`), 화면에 박은 치수, 오버레이의 수동 `z-index`, `space-x-*`. 시맨틱 토큰 · `size` prop · `flex gap-*` 을 씁니다.
- **composition.** boolean prop 으로 동작을 구분하지 않고 variant 컴포넌트로 나눕니다. `use client` 는 잎에만 둡니다.
- **데이터는 창구를 거쳐 받습니다.** 처음 그릴 값은 서버 컴포넌트가, 바꾸기는 Server Action 이 창구를 그대로 호출하고(`data-fetching.md`),
  창구는 `asPerson` · `asSignedIn`(`app/api/_lib/kernel.ts`)으로 감싸 커널을 호출합니다. 독립 요청은 `Promise.all` 이고 목록에서 한 건씩 실행되지 않습니다(N+1).
- 화면의 문구(버튼 · 라벨 · 빈 화면 · 오류)은 `ux-writing` 스킬의 규약을 따릅니다.
- 상태 값은 `StatusBadge`, 화면 헤더는 `PageHeader`(`ScreenFrame`), 실패 한 줄은 `ErrorText`, 지금 시각은 `useNow` 로 그립니다.
- ⚠ 목록 표는 아직 `DataTable` 로 옮기지 않았습니다. 칸이 글자만 받아 링크와 설명 줄을 잃고, 표에 이름(`aria-label`)이 없어 e2e 가
  표를 찾지 못하며, 10줄마다 페이지를 나눕니다. 블록이 셋을 받으면 옮깁니다.

## 정적 껍데기

「프레임은 미리 굽고, 기다림은 데이터 가까이에서, 같은 모양으로」입니다.

| 원칙 | 무엇을 하나 |
|---|---|
| 1. 요청과 상관없는 것은 미리 굽는다 | 제목 · 폼 · 버튼 · 목록의 헤더는 데이터를 기다리지 않고 선다 |
| 2. 기다림은 데이터를 읽는 조각 바로 바깥에만 | `<Suspense>` · 로딩 상태는 값을 읽는 잎을 감싼다. 화면 전체를 비워 두지 않는다 |
| 3. 뼈대를 따로 그리지 않는다 | 기다리는 얼굴은 **같은 컴포넌트의 `loading`** 이다. 값 부분만 막대로 둔다 |
| 4. 권한 확인은 프레임을 막지 않는다 | 판정은 창구의 `asPerson` 이 하고, 화면은 401 · 403 의 `reason` 을 받아 `/login` · `/no-access` 로 보낸다 |
| 5. 구울 수 없는 값을 프레임에 넣지 않는다 | 쿠키 · 주소 값 · 시각 · 난수는 값을 그리는 조각 안에서만 |
| 6. 라우트의 fallback 도 그 화면의 얼굴이다 | 동적 라우트의 `<Suspense fallback>` 은 화면이 내보내는 `*Pending`(헤더 · 탭 · 표 헤더가 서고 값만 막대)이다. 두루 쓰는 `ScreenPending` 을 두면 얼굴이 두 번 바뀐다 |

- 확인은 셋입니다. 개발 서버의 「Blocking Route」 오버레이, `next build`, 그리고 `npm run check:skeleton` 입니다. 마지막 것은
  DB 응답을 늦춘 프로덕션 서버에서 기다리는 얼굴과 채운 화면의 상자 위치를 비교합니다(`scripts/skeleton-check.mjs`).
- ⚠ 표 블록(`DataTable`)을 기다리는 얼굴로 쓰면 TanStack 이 개발 모드에서 `Date.now()` 를 호출해 「Blocking Route」가 표시됩니다.
  줄 없이 기다리는 표는 TanStack 을 세우지 않고 열 명세만으로 같은 모양을 그립니다.
- 셸의 프레임(조직 선택하기 · 브랜드 · 계정 · 사이드바 목록)은 `(app)/layout.tsx` 가 서버에서 창구의 GET 을 호출해 **약속째** 넘기고
  잎이 `use()` 로 읽습니다(`_lib/loadShell.ts`). 레이아웃에서 기다리면 모든 페이지가 요청 시점으로 밀립니다.
- 페이지는 맨 바깥을 `PageTransition` 으로 감쌉니다(레이아웃에 두면 페이지가 바뀌어도 전환이 일지 않습니다). 사이드바의 층은
  `addTransitionType` 의 `layer-in` · `layer-out` 으로 옆으로 밉니다. 애니메이션은 `app/transitions.css` 한 곳에 두고
  `prefers-reduced-motion` 이면 멈춥니다.
