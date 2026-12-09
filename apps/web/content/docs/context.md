세 저장소는 에이전트가 읽는 지시문을 **「언제 읽히나」** 로 나눠 둡니다. 모든 작업에 걸리는 것만 늘 읽히는 자리에 두고, 나머지는 그 파일을 열 때나 찾아 읽을 때 읽힙니다. 컨텍스트를 아끼고, 같은 문장이 두 군데서 어긋나지 않게 하려는 것입니다.

## 문장이 가는 자리

| 그 문장이 | 가는 자리 | 언제 읽히나 |
|---|---|---|
| 모든 작업에 걸린다 | 루트 `CLAUDE.md`(120줄까지) | 늘 |
| 한 층의 금지와 규약 | `.claude/rules/<층>.md`(머리에 `paths`) | 그 경로의 파일을 열 때 |
| 용어의 뜻과 코드 이름 | 용어집 | 코드 파일을 열 때 |
| 앱 · 패키지 · crate 하나의 함정 | 그 폴더의 `CLAUDE.md` | 그 폴더의 파일을 열 때 |
| 왜 그렇게 정했나 | `docs/decisions/` | 찾아 읽을 때 |
| 자동으로 검사할 수 있다 | `scripts/` 의 검사. 문장은 지운다 | `pr:check` |
| 코드를 읽으면 안다 | 어디에도 적지 않는다 | — |

> [!IMPORTANT]
> 루트 `CLAUDE.md` 가 120줄을 넘으면 `check:claude-md` 가 막습니다. 새 문장을 더하려면 다른 문장을 알맞은 자리로 옮깁니다.

## paths 머리

규칙 파일은 머리의 `paths` 에 맞는 파일을 열 때만 읽힙니다.

```md .claude/rules/screens.md
---
paths:
  - "apps/**/*.{tsx,css}"
  - "packages/blocks/**"
  - "packages/ui/**"
---

# 화면 규약
```

## 저장소마다의 자리

| 자리 | harmony-agent | higgs | orbital |
|---|---|---|---|
| 층의 규칙 | data-fetching · database · file-size · invariants · next-react · screens · testing | domain · adapters · tests · migrations · claude-md | domain · adapters · tests |
| 용어 | `docs/용어.md` | `.claude/rules/glossary/drive.md` | `.claude/rules/glossary/orbital.md` |
| 폴더의 `CLAUDE.md` | 앱 셋 · 패키지 여덟(`kernel` 이 가장 큽니다) | higgs-core · higgs-fuse · higgs-cli | apps/dashboard |
| 지금 되는 것 | `docs/지도.md` | `docs/지도.md` | `docs/지도.md` |
| 실물에서 본 것 | `docs/findings.md` | — | `docs/findings.md` |

## 스킬 · 리뷰어 · 훅

- **스킬**(`.claude/skills/`): 과정의 정본은 `spec-by-test` · `tdd` · `pr-check` · `progress-board`, 글은 `fluent-korean`(문서 · 주석) · `ux-writing`(화면의 글)입니다.
- **리뷰어 에이전트**: `convention-reviewer` · `security-reviewer` · `ux-writing-reviewer`. `pr-check` 가 함께 띄웁니다.
- **훅**: 파일을 고친 직후 줄 수를 알리는 PostToolUse 훅(`.claude/hooks/report-size.mjs`). 새 파일은 500줄까지입니다.

## 어디에 둘지 헷갈리면

이 순서로 묻습니다.

1. 모든 작업에 걸리나? → 루트 `CLAUDE.md`
2. 한 층에만 걸리나? → `.claude/rules/`
3. 용어인가? → 용어집
4. 한 폴더의 함정인가? → 폴더의 `CLAUDE.md`
5. 까닭인가? → `docs/decisions/`
6. 검사로 바꿀 수 있나? → `scripts/`
