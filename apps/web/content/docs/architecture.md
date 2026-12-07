세 저장소는 같은 모양의 층을 둡니다. 순수한 **도메인**이 가운데 있고, 바깥 세계에 닿는 **어댑터**가 그 둘레에, 사람과 프로그램이 부르는 **앱**이 맨 바깥에 섭니다.

## 층과 의존 방향

의존은 바깥에서 안으로 한 방향입니다. 도메인은 파일 · 네트워크 · 시계 · 난수에 닿지 않습니다.

| 저장소 | 도메인 | 어댑터 | 앱 | 층을 정하는 곳 |
|---|---|---|---|---|
| harmony-agent | `session` · `agents` · `apps` · `workflows` | `kernel` · `store` · `higgs` | `apps/web` · `apps/console` | `packages/shared/scripts/check-dependencies.mjs` |
| higgs | `higgs-core` · `higgs-formats` | `higgs-store` · `higgs-fuse` | `higgs-server` · `higgs-cli` | `scripts/check-layers.mjs` |
| orbital | `orbital-core` | `orbital-pg` · `proxy` · `router` · `source` · `run` · `backup` | `orbital-server` · `orbital-cli` | `scripts/check-layers.mjs` |

> [!IMPORTANT]
> **새 패키지 · crate 를 만들면 `LAYER` 표에 줄을 더하는 것이 첫 작업입니다.** 표에 없으면 검사가 막습니다. 도메인의 런타임 의존은 harmony-agent 는 `effect`, higgs 는 `serde` · `sha2`, orbital 은 `serde` 뿐입니다.

## Harmony OS 의 워크스페이스

| 자리 | 무엇 |
|---|---|
| `apps/web` | 사람이 보는 창(Next 16 · React 19). 포트 3800, e2e 3801. 이 문서도 여기 있습니다 |
| `apps/console` | 앱 개발자의 콘솔. 창과 같은 커널 · DB · 로그인. 포트 3830 |
| `apps/extension` | 사람의 브라우저를 잇는 확장 |
| `packages/session` · `agents` · `apps` | 도메인. 순수 함수와 Effect Schema 만 둡니다 |
| `packages/kernel` · `store` | 어댑터. Agent SDK · 녹화 재생 · DB · 바이트 저장소 |
| `packages/higgs` | 프로젝트 공간의 드라이브. 엔진(Rust → WASM)과 commit · 조각 저장 |
| `packages/ui` · `blocks` | tyohnn 에서 받은 컴포넌트와 그것을 조합한 화면 형태 |
| `supabase/migrations` | `os` · `higgs` 스키마의 표 |

## 턴 하나는 서버가 조합하고 샌드박스가 실행합니다

Agent SDK(클로드 코드)는 자리마다의 샌드박스 안에서 실행되어 Bash · Read · Edit · Grep 을 디스크에서 그대로 씁니다. 대신 비밀 · DB · 승인 · 시스템 도구는 서버에 두고, 샌드박스의 실행기가 서버로 나가는 연결 하나를 맺습니다. 그래서 누가 무엇을 보는지의 규칙을 바꿔도 샌드박스 쪽 코드는 그대로입니다.

1. **사람의 말.** 프로젝트 채널에 남깁니다. `routeOf` 가 받는 이를 고릅니다. 멘션이 없으면 코디네이터의 채널 세션, 멘션하면 그 메시지 아래 스레드 세션입니다.
2. **관문.** 행위자를 요청마다 경계에서 넘기고 조직 · 프로젝트를 판정합니다. 남의 프로젝트면 `view-only` 입니다. RLS 는 모두 거절이고 서버만 읽습니다.
3. **턴 명세 조합.** 지침 · 규칙 · 메모리는 시스템 프롬프트로, 채널 브리핑은 메시지 앞에, 도구 · 앱 · 스킬 · 모델은 명세로 싣습니다(`real.ts`).
4. **실행기.** 샌드박스에서 `query()` 를 부릅니다. 환경 변수에 비밀이 없고, 모델 호출은 서버의 게이트웨이와 짧게 사는 키로 합니다.
5. **승인.** `canUseTool` 은 서버가 [도구 권한](/docs/permissions) 세 겹으로 판정합니다.
6. **이벤트.** `SessionEvent` 를 DB 에 덧붙이고 조직의 로그에 남깁니다. 창은 지문 신호로 다시 그립니다.
7. **턴 끝.** 바뀐 파일을 드라이브로 올려 Higgs commit 하나로 남깁니다. `thread.done` → 보고 → 작업 감시자로 이어집니다.

## 화면의 문은 셋입니다

- **프록시**(`src/proxy.ts`)는 세션 쿠키가 있는지만 보고 `/login?next=` 로 보냅니다. 창구 · 로그인 · 샌드박스 출처 · 이 문서(`/docs`)는 지나지 않습니다.
- **셸의 `Gate`** 가 서명과 소속을 봅니다.
- **창구마다의 관문**(`asPerson` · `asSignedIn`)이 같은 것을 다시 보고 커널을 부릅니다.

> [!NOTE]
> 화면이 처음 그릴 값은 서버 컴포넌트가 `<Suspense>` 안에서 창구를 그대로 불러 읽고, 바꾸기는 Server Action 이 합니다. 실시간은 SSE 의 「바뀌었다」 신호를 받아 `router.refresh()` 합니다. 규칙은 `.claude/rules/data-fetching.md` 에 있습니다.
