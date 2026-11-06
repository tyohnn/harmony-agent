# org

조직과 사람의 도메인입니다. 판정받는 쪽(`Actor`)과 조직의 사람(`Member`), 관문의 판정, 초대 · 구성원 빼기와 역할을 둡니다. 표는 `org`
스키마(`tenant` · `member` · `invitation` · `local_account`)에 있습니다. `effect` 밖의 런타임 의존을 넣지 않습니다.
도메인 패키지끼리의 의존은 `ledger → collab → agents → org` 한 방향이고, 그 아래에 `apps` · `session` 이 있습니다. 표는 같은 이름의 스키마에 둡니다(`ledger` 의 세션 표만 `sessions` 스키마).

| 파일 | 맡는 것 |
|---|---|
| `actor.ts` | 판정받는 쪽(`Actor`: 사람 · 배포)과 같은 쪽인지(`sameActor`), 조직의 사람(`Member`: 역할 owner · member). 팀 · 채널 · 드라이브의 판정이 모두 이 모양을 받는다 |
| `tenant.ts` | 조직 하나(`Tenant`) |
| `identity.ts` | 부르는 쪽(`Principal`: 사람 · 시스템)과 관문의 판정(`admit`: 세션 → 조직 소속, 고른 조직이 소속에 없으면 첫 소속), 조직 바꾸기(`switchTenant`), 소속 · 로컬 계정의 모양(12단계) |
| `organization.ts` | 조직 만들기 · 초대 · 구성원 빼기와 역할(12c). 조직 이름(`organizationName`, 1~40자) · 다루는 사람(`canManageMembers`: 소유자) · 초대의 모양과 상태(`Invitation` · `invitationStatus`, 7일 만료 `invitationExpiry`) · 초대 만들기(`inviteVerdict`: 같은 이메일에 기다리는 초대가 있으면 막는다) · 받기(`acceptVerdict`: 초대받은 이메일만, 이미 구성원이면 역할을 둔다) · 빼기와 역할(`memberChangeVerdict`: 마지막 소유자는 빼거나 내리지 못한다) |
