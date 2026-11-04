---
paths:
  - "supabase/**"
  - "packages/adapters-postgres/**"
  - "packages/adapters-storage/**"
  - "scripts/migration-rehearsal*"
  - "scripts/migration-rehearsal/**"
---

# 데이터베이스

마이그레이션과 어댑터를 고칠 때 읽힙니다. 스키마마다의 소유와 롤은 `docs/architecture.md` 「데이터베이스」에 있습니다.

- 정본은 `supabase/migrations/` 이고 **손으로 씁니다.** `db pull` · `db diff` 로 파일을 만들지 않습니다. 머지된 마이그레이션은
  고치지 않고 새 파일을 더합니다. 절차는 `docs/supabase-migrations/README.md`, 번호는 `docs/dev/migrations.md` 에 있습니다.
- ⚠ **칸과 표를 지우거나 이름을 바꾸는 변경은 두 번에 나눕니다.** 마이그레이션이 앱 배포보다 먼저 적용되어 그 사이에 직전 코드가
  새 스키마 위에서 돌기 때문입니다. 먼저 코드가 그것을 더 읽고 쓰지 않게 배포하고, 다음 PR 에서 지웁니다. 이름 변경은
  새 칸 추가 → 양쪽 쓰기 → 옮기기 → 옛 칸 삭제입니다.
- `supabase db reset` 은 로컬 전용입니다. ⚠ `--linked` 는 원격을 지우므로 쓰지 않습니다.
- **앱마다 접속 롤이 하나**(`web_app` · `agent_app`)이고 모두 `bypassrls` 라 **GRANT 가 유일한 경계**입니다. 표마다 RLS 를 켜고
  `deny_all` 을 둡니다. 빌려 읽는 표에는 컬럼 단위로 SELECT 만 줍니다. 계약 테스트도 소유자가 아니라 앱의 롤로 붙습니다.
- 새 도메인은 **새 스키마**로 섭니다. 스키마를 앱 이름으로 짓지 않고 업무 영역으로 짓습니다.
- 포트와 어댑터는 다른 커밋이고, 계약 테스트 한 벌이 메모리 구현과 Postgres 구현을 함께 잽니다. 범위(테넌트)를 받는 포트
  메서드마다 「두 테넌트: 」로 시작하는 장면이 있어야 합니다(`check:two-tenant`, 아직 없는 것은 `two-tenant-pending.json`).
- 원격의 가린 데이터에 미리 붓는 리허설은 `config.rehearsal` 을 채운 저장소에서 `pr:check` 가 돌립니다(`scripts/migration-rehearsal.mjs` 머리말).
- **DB 의 값과 짝인 코드 상수**(테넌트 종류 · 상태 이름 · 버킷의 MIME 목록 · 객체 경로 규칙)는 한 파일에 모으고, 그 상수 위에
  「DB 의 무엇과 짝인지」(마이그레이션 파일과 제약 이름)를 주석으로 적습니다. 한쪽을 고치는 PR 은 다른 쪽도 함께 고칩니다.
