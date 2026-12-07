**Orbital** 은 개발 에이전트를 위한 배포 레이어입니다. 고객마다 갈라진 앱을 고객마다의 서버와 Postgres 로 세우고, DB 의 역할 · 권한 · 비밀을 선언으로 받아 레이어가 세웁니다. Harmony 의 제품 가운데 하나이지만 독립 서비스이고, 고객은 **팩토리**입니다.

```cards
작업 · git · 승격 | 에이전트의 코드가 운영에 오르기까지 | /docs/orbital-flow
선언 파일과 권한 표 | orbital.toml 과 db/access.toml | /docs/orbital-manifest
지키는 규칙 | 값 · 신원 · 열쇠 · 밖으로 나가는 요청 | /docs/orbital-security
용어집 | 팩토리 · 인스턴스 · release · router | /docs/glossary
```

## 팩토리 뒤에 숨는 기계

팩토리는 스캐폴드와 개발 플러그인을 만들어 자기 고객에게 파는 개발사입니다. 팩토리의 고객 하나마다 **인스턴스**(코드 저장소 + database + 도메인)가 서고, 에이전트는 팩토리의 플러그인(MCP 도구 + 스킬 + git 원격)만 씁니다.

```text
에이전트 ──MCP 도구 · git──▶ 팩토리의 서버 ──service key · 작업 토큰──▶ Orbital 레이어
                                                                    ├─ 인스턴스 A (운영 · 프리뷰)
                                                                    ├─ 인스턴스 B
                                                                    └─ …
```

> [!IMPORTANT]
> **에이전트는 레이어를 직접 부르지 않습니다.** 레이어의 주소와 토큰은 팩토리의 서버 안에만 둡니다. 레이어의 오류 문구도 어느 도구로 고칠지 말하지 않습니다.

## 인스턴스

하위 도메인 `<인스턴스>` · `<인스턴스>-preview` 로 섭니다. 선언 파일 `orbital.toml` 과 권한 표 `db/access.toml` 로 역할 · 권한 · 비밀을 세우고, router 가 세션을 확인해 서명된 신원을 실으면 앱의 행 단위 규칙은 그것만 읽습니다. rollout 이 앱의 업데이트 하나를 인스턴스들에 물결로 밉니다.

## 구조

| crate | 층 | 무엇 |
|---|---|---|
| `orbital-core` | 도메인 | 선언 · 권한 표 · 범위 판정 · 승격 규칙 · `host::judge_host` · `webhook` · `oauth` |
| `orbital-pg` | 어댑터 | 역할과 권한을 실제 PostgreSQL 에 세우고 읽기 |
| `orbital-proxy` | 어댑터 | 비밀번호 없는 DB 연결 |
| `orbital-router` | 어댑터 | 하위 도메인 가르기, 세션 확인, 서명된 신원 |
| `orbital-source` | 어댑터 | 인스턴스마다의 git, rollout |
| `orbital-run` · `orbital-backup` | 어댑터 | 실행기, 기반 백업과 시점 복구 |
| `orbital-server` · `orbital-cli` | 앱 | 관리 서버(HTTP API)와 `orbital check` · `plan` · `diff` |

대시보드(`apps/dashboard`)에서 팩토리 제작자가 가입하고 API 키를 냅니다. 팩토리를 새로 세우려면 `templates/factory-starter` 를 복사해 제 앱과 가격만 채웁니다.

```bash
node scripts/new-factory.mjs
```
