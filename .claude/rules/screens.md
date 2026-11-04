---
paths:
  - "apps/**/*.{tsx,css}"
  - "packages/blocks/**"
  - "packages/ui/**"
---

# 화면 규약

화면 코드를 고칠 때 읽힙니다. 첫 화면의 틀(정적 껍데기)은 아래 「정적 껍데기」 절이 정본이고, 루트 `CLAUDE.md` 에는 한 줄만 둡니다.

- **`@os-playground/ui` 와 `@os-playground/blocks` 만 씁니다.** 화면은 블록으로 조립하고, 맞는 블록이 없을 때만 ui 프리미티브로 짭니다.
  같은 조합이 두 화면 이상에서 되풀이되면 블록 후보로 올립니다(`packages/blocks/CLAUDE.md`).
- ⚠ `packages/ui/src/components/**` 와 `packages/ui/src/blocks/**` 는 tyohnn 이 내려준 원본입니다. 손으로 고치지 않고 tyohnn 에서
  다시 받습니다(`docs/design-system/README.md`). 아이콘은 `@os-playground/ui/icons` 의 의미 이름만 씁니다.
- ❌ 원시 색(`bg-blue-500`), 화면에 박은 치수, 오버레이의 수동 `z-index`, `space-x-*`. 시맨틱 토큰 · `size` prop · `flex gap-*` 을 씁니다.
- **composition.** boolean prop 으로 동작을 가르지 않고 variant 컴포넌트로 나눕니다. `use client` 는 잎에만 둡니다.
- **데이터는 RSC 에서 시작해 흘려보냅니다.** 독립 작업은 `Promise.all` 이고 목록에서 한 건씩 돌지 않습니다(N+1).
- 화면의 글(단추 · 라벨 · 빈 화면 · 오류 · 메일)은 `ux-writing` 스킬의 규약을 따릅니다.

## 정적 껍데기

「틀은 미리 굽고, 기다림은 데이터 가까이에서, 같은 모양으로」입니다.

| 원칙 | 무엇을 하나 | 본보기 |
|---|---|---|
| 1. 요청과 상관없는 것은 미리 굽는다 | 제목 · 폼 · 단추 · 목록의 머리는 `<Suspense>` **밖**에 둔다 | `apps/web/src/app/(app)/notes/page.tsx` |
| 2. `<Suspense>` 는 데이터를 읽는 조각 바로 바깥에만 | `params` · `searchParams` 는 약속 그대로 안쪽 조각에 넘긴다 | `notes/[noteId]/page.tsx` 의 `NoteDetail`, `login/page.tsx` 의 `LoginPanel` |
| 3. 뼈대를 따로 그리지 않는다 | 기다리는 얼굴은 **같은 컴포넌트의 `loading`** 이다. 값 자리만 막대(`PendingText`) | `ItemList loading` · `PageHeader loading` · `NoteView view={null}` |
| 4. 권한 확인은 틀을 막지 않는다 | `AuthGate` 는 옆의 `<Suspense fallback={null}>` 에 선다. 데이터는 조회마다 `appRead` 가 지킨다 | `apps/*/src/app/(app)/layout.tsx` · `apps/*/src/lib/read.ts` |
| 5. 구울 수 없는 값을 틀에 넣지 않는다 | 쿠키 · 주소 값 · 시각 · 난수는 값을 그리는 조각 안에서만 | `NoteView view={null}` 은 고정된 막대만 그린다 |

- 셸 안쪽 화면이 읽는 길은 `appRead((actor) => …)`, 쓰는 길은 `appAction` 하나입니다. `lib/readBoundary.test.ts` 가 행위자를 직접
  얻는 화면과 따로 그린 뼈대(`Skeleton` · `bg-skeleton`)를 막습니다.
- 확인은 셋입니다. 개발 서버의 「Blocking Route」 오버레이, `next build` 와 구운 HTML(`.next/server/app/<라우트>.html` 에
  `data-slot="page-header"` · `data-loading`), 그리고 `npm run check:skeleton` 입니다. 마지막 것은 DB 응답을 늦춘 프로덕션 서버에서
  기다리는 얼굴과 채운 화면의 상자 위치를 견줍니다(`scripts/skeleton-check.mjs`).
- ⚠ 표 블록(`DataTable`)을 기다리는 얼굴로 쓰면 TanStack 이 개발 모드에서 `Date.now()` 를 불러 「Blocking Route」가 뜹니다.
  줄 없이 기다리는 표는 TanStack 을 세우지 않고 열 명세만으로 같은 모양을 그립니다.
