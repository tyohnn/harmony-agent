---
paths:
  - "supabase/**"
  - "packages/store/**"
  - "scripts/db-*.sh"
  - "scripts/migration-*"
  - "scripts/migration-rehearsal/**"
---

# 데이터베이스

마이그레이션과 DB 의 Postgres 구현을 고칠 때 읽힙니다. 표의 모양은 Managed Agents 를 따릅니다
(`docs/decisions/2026-11-04-DB-는-Managed-Agents-모양을-따른다.md`).

- 정본은 `supabase/migrations/` 이고 **손으로 씁니다.** `db pull` · `db diff` 로 파일을 만들지 않습니다. 머지된 마이그레이션은
  고치지 않고 새 파일을 더합니다. 파일 이름은 `YYYYMMDDHHMMSS_<무엇>.sql` 이고 `check:migrations` 가 이름과 차례를 검사합니다.
  번호는 머지 직전에 `main` 의 맨 뒤로 보냅니다.
- ⚠ **칸과 표를 삭제하거나 이름을 바꾸는 변경은 두 번에 나눕니다.** 마이그레이션이 앱 배포보다 먼저 적용되어 그 사이에 직전 코드가
  새 스키마 위에서 실행되기 때문입니다. 먼저 코드가 그것을 더 읽고 쓰지 않게 내고, 다음 PR 에서 지웁니다. 이름 변경은
  새 칸 추가 → 양쪽 쓰기 → 옮기기 → 옛 칸 삭제입니다.
- 로컬 DB 는 `scripts/db-local.sh`(도커 없이) · `scripts/db-docker.sh` 가 매번 새로 세웁니다. ❌ 원격 DB 에 직접 쓰기는 하지 않습니다. 마이그레이션은 Supabase 의 GitHub 연동이 `main` 머지에 맞춰 적용하고, 실패하면 사람이 준 로그로 고칩니다.
- ⚠ **RLS 는 모두 거절입니다**(`docs/decisions/2026-11-04-RLS-는-모두-거절하고-서버가-읽는다.md`). 새 표마다 RLS 를 켜고
  `<표>_deny_all` 정책을 두며 `anon` · `authenticated` 에 권한을 주지 않습니다. 커널은 service_role(또는 소유자)로 붙고,
  조직으로 좁히는 일은 `packages/store` 의 질의가 합니다.
- 포트와 어댑터는 다른 커밋이고, 계약 테스트 한 세트(`packages/agents/src/contract-*.ts`)가 메모리 구현과 Postgres 구현을 함께 테스트합니다.
  조직을 받는 포트 메서드마다 「두 조직: 」로 시작하는 장면이 있어야 합니다(`check:two-tenant`, 아직 없는 것은 `two-tenant-pending.json`).
- 원격의 가린 데이터에 미리 붓는 리허설은 `config.rehearsal` 을 채운 뒤 `pr:check` 가 실행합니다(`scripts/migration-rehearsal.mjs` 헤더 주석).
  지금은 비어 있어 「쓰지 않음」입니다.
- **DB 의 값과 짝인 코드 상수**(상태 이름 · 역할 · 버킷의 MIME 목록 · 객체 경로 규칙)는 한 파일에 모으고, 그 상수 위에
  「DB 의 무엇과 짝인지」(마이그레이션 파일과 제약 이름)를 주석으로 적습니다. 한쪽을 고치는 PR 은 다른 쪽도 함께 고칩니다.
- **로컬 스택의 포트.** 리눅스에서는 도커 없이 `scripts/db-local.sh` 가 Postgres 16 을 `.sessions/pg` 에서 실행하고, 맥 · 윈도는 `scripts/db-docker.sh` 가 같은 일을 합니다.
  포트는 이 저장소의 대역 **5442x** 의 DB 번호(54422)이고, 이웃 저장소와 겹치지 않습니다(resolv-ai 5432x · genwood 5434x · hathway 5436x · agent-campus 5438x · scaffold 5440x).
  `DATABASE_URL` 이 없으면 셸은 파일 DB(`.sessions/ledger`)로 실행됩니다.
