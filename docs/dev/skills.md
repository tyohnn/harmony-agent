# 스킬

루트 `CLAUDE.md` 에서 옮겨 온 스킬의 지도입니다. 스킬은 `.claude/skills/` 에 있고, 클로드 코드는 각 스킬의 설명을 보고 그 일을 할
때 스스로 읽습니다. 여기는 사람이 「무엇이 있고 언제 쓰는가」를 찾아보는 자리입니다.

33종은 resolv-ai 와 같은 벌이고 출처와 해시는 루트 `skills-lock.json` 이 고정합니다. `ux-writing` 은 이 스캐폴드에서 세운 화면 글의
규약입니다. 잠금에 없는 것(`spec-by-test` · `tdd` · `security-check` · `fluent-korean` 등)은 resolv-ai 에서 쓴 것이고, 그 가운데
저장소의 경로를 가리키는 `spec-by-test` · `security-check` 는 이 스캐폴드의 경로로 맞춰 두었습니다. 모듈이 들여온 스킬은 그
모듈과 함께 들어오고 나갑니다(`modules/<이름>/owns.json` 의 `skills`).

스킬은 세 갈래이고 섞지 않습니다.

| 갈래 | 자리 | 내보내는 법 |
|---|---|---|
| 개발용(클로드 코드가 저장소에서 일할 때) | `.claude/skills/` | 저장소에 두면 끝입니다 |
| 제품 안 에이전트용(`apps/agent` 의 대화가 읽는다) | 제품의 장부(DB)나 그 앱의 코드 | 운영팀이 검토하고 게시합니다 |
| 사용자 플러그인용(ChatGPT 앱 · 바깥 플러그인) | 그 플러그인의 꾸러미 | 사람이 심사에 내고 나눠 줍니다 |

이 문서는 첫 갈래만 다룹니다.

## 저장소를 짜고 맞출 때

- **모듈을 나중에 붙이거나 뗄 때는 `/scaffold-add <모듈>` · `/scaffold-remove <모듈>` 입니다.** 원본 경로와 이 저장소를 만든 설정
  (이름 · 포트 · 켠 모듈)은 루트 `scaffold.json` 에 있습니다. 스크립트가 원본에서 기준 둘을 찍어 차이를 옮기고, 붙지 않은 자리는
  에이전트가 그 모듈의 `wiring.md` 를 보고 풉니다.
- **복제한 화면을 제품에 맞출 때는 `/scaffold-fit` 입니다.** 만든 직후의 첫 일이고, 제품이 자라 화면 구조를 다시 짤 때도 부릅니다.
  고칠 화면 모듈은 먼저 제품 코드로 편입합니다(원본의 `scripts/module-adopt.mjs`). 편입한 모듈은 `scaffold.json` 의 `adopted` 에 남고,
  그 뒤로는 `/scaffold-add` · `/scaffold-remove` 가 다루지 않습니다.
- **화면 구조(라우트 그룹 · 목록 · 상세 · 탭 · 시트 · 다이얼로그 · 메뉴)를 정할 때는 `ia-design` 을 읽습니다.** 모양은 tyohnn 이,
  무엇이 어느 화면 · 어느 그릇에 서는지는 이 스킬이 맡습니다. 차례는 핵심 루프 → 객체 → 라우트 → 그릇입니다.
- **새 앱을 기획하거나 기능이 많아진 앱을 다시 좁힐 때는 `sharpen-app-plan` 으로 사용자와 질문을 주고받습니다.** 고객 한 사람 ·
  쓰는 때 · 해피 케이스 하나 · 다섯 단계 이하의 사용 시나리오를 정해 기획 문서 한 장을 남깁니다. `create.sh --brief` 보다 먼저입니다.
- **ChatGPT 플러그인 제품을 처음부터 출시까지 세울 때는 `chatgpt-plugin-launch` 를 따릅니다.** 실제로 밟은 순서(기획 · 출시 전 ·
  제출)와 함정을 단계마다 적은 체크리스트이고, 긴 설명은 그 폴더의 `references/` 에 있습니다.

## 기능을 만들 때

- **기능을 만들기 전에는 `spec-by-test` 를 읽습니다.** 그다음 `tdd` 로 넘어갑니다.
- 코드 작업에서 자주 쓰는 것: `effect-ts`, `next-best-practices`, `next-cache-components`, `shadcn`, `supabase`,
  `supabase-postgres-best-practices`, `vercel-react-best-practices`, `vercel-composition-patterns`, `webapp-testing`, `ai-sdk`,
  `e2e-testing-patterns`.
  과금 · 환불 · 결제 실패의 갈래와, 고른 것을 테스트 이름으로 굳히는 자리가 있습니다.
- **공개 화면을 검색과 AI 답변에 드러낼 때는 SEO 세 스킬을 읽습니다.** `seo` 는 기술 SEO, `ai-seo` 는 AI 검색이 인용하기 좋은 글의
  짜임과 `llms.txt`, `schema` 는 schema.org JSON-LD 입니다. Next 의 파일 규약은 `next-best-practices` 가 맡습니다.

## 글을 쓸 때

- **화면의 글(단추 · 라벨 · 설명 · 빈 화면 · 오류)을 쓸 때는 `ux-writing` 을 읽습니다.** 코드가 선 다음 글만 따로 한 번 보고, 끝나면
  `node .claude/skills/ux-writing/scripts/scan-copy.mjs apps/<앱>/src` 를 돌립니다. 그다음 서브에이전트 `ux-writing-reviewer` 에게
  **볼 범위만** 넘겨 새 눈으로 검토받습니다(`.claude/agents/`).
- 한국어 산문(문서 · PR · 주석)을 쓸 때는 `fluent-korean` 을 먼저 읽습니다. 화면의 글과 규약이 다릅니다. 문장 규약의 원문과 라이선스
  사본은 `.claude/output-styles/` 에 있습니다.

## PR 을 내기 전에

- **`pr-check` 스킬을 따릅니다.** 기계 점검 · 리뷰어 셋 · ✗ 와 △ 의 처리 · push 한 번의 절차가 거기 있습니다.
- 리뷰어 셋은 모두 `.claude/agents/` 의 서브에이전트입니다. 보안은 `security-reviewer`(경계의 정본은 `security-check` 스킬)와 내장
  `security-review` 를 함께, 구조 · 컴포넌트 · 블록 · 정적 껍데기 · 클린 코드는 `convention-reviewer`, 화면 글은 `ux-writing-reviewer` 가 봅니다.
- `pr:check` 의 결과는 `progress-board` 스킬대로 진행 도식으로도 그려 대화에 붙입니다.
