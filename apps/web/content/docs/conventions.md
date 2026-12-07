## 코드

| | harmony-agent | higgs · orbital |
|---|---|---|
| 서식 | Allman brace, 4칸 들여쓰기, 세미콜론 | `rustfmt` 기본값. SDK 의 TypeScript 는 Allman · 4칸 · 세미콜론 |
| 금지 | `any`(`unknown` 과 타입 가드를 씁니다) | `any`, orbital 은 `unsafe` |
| 검증 | Effect `Schema`(zod 아님) | serde |
| 아이콘 | `@os-playground/ui/icons` 의 의미 이름만 | — |

```ts
export const pageOf = (slug: string): DocPage | undefined =>
{
    if (slug === "")
    {
        return undefined;
    }

    return DOC_PAGES.find((page) => page.slug === slug);
};
```

## 화면(harmony-agent)

- `@os-playground/ui` 와 `@os-playground/blocks` 만 씁니다. 원시 색(`bg-blue-500`), 화면에 박은 치수, 오버레이의 수동 `z-index` 는 쓰지 않고 시맨틱 토큰을 씁니다.
- `use client` 는 잎에만 둡니다. 레이아웃 · 페이지 최상단에서 `params` · `cookies()` 를 기다리지 않고 `<Suspense>` 안으로 내립니다.
- 렌더 중 `Date.now()` · `Math.random()` 을 부르지 않습니다.
- 새 파일은 500줄까지입니다.

## 글

- 주석 · 문서 · 커밋 메시지 · 테스트 이름은 **한국어**입니다.
- 사람이 읽는 산문은 `fluent-korean`, 화면의 글은 `ux-writing` 스킬을 따릅니다.
- 오류 문구는 합니다체로 쓰고(Higgs · Orbital), 무엇을 고치면 되는지를 함께 적습니다. 화면의 글은 해요체입니다.
- 문장 안에서 사람은 「{이름} 님」으로 부르고 조사는 「님」에 붙입니다. 고용한 에이전트의 이름에는 님을 붙이지 않습니다(「카피가 전했어요」).

## 커밋

```text
feat(core): 범위 밖의 경로는 읽지 못하게 막음
```

형식은 `<타입>(<스코프>): <한 줄>` 입니다.

| 칸 | 값 |
|---|---|
| 타입 | feat · fix · refactor · test · chore · docs |
| 스코프 | harmony-agent 는 워크스페이스 이름(`web` · `kernel`), higgs · orbital 은 crate 이름에서 접두어를 뺀 것(`core` · `cli`)이나 `sdk` · `spec` · `repo` |

> [!IMPORTANT]
> 한 커밋은 한 가지 책임만 바꾸고 각 커밋이 검사를 통과합니다. 나누는 커밋(`refactor`)과 기능 커밋을 섞지 않습니다. 리뷰어가 옮긴 줄과 바뀐 줄을 가리지 못합니다.
