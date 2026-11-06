# 환경은 Managed Agents 모양을 따르고 배포가 가리킨다

- 날짜: 2026-11-05
- 근거: 13단계(배포마다의 컴퓨터)를 사람과 나눈 대화(「사람마다 컴퓨터 하나가 아니라 에이전트마다 규격이 나뉜 컴퓨터」), Managed Agents
  문서의 Environments · Sessions · Create Environment, Vercel Sandbox 문서
- 자리: `packages/agents/src/environment.ts` · `computer.ts` · `packages/kernel/src/environments.ts` · `computers.ts` ·
  `supabase/migrations/20261105900000_environments.sql` · `apps/shell/src/app/(app)/agents/environments`

## 무엇을 정했나

`agents.environment` 표만 있고 아무도 읽지 않던 환경을 Managed Agents 의 Environment 와 같은 객체로 세웠다. 13단계 가운데 샌드박스 없이
할 수 있는 몫이다. 컴퓨터를 실제로 샌드박스에 띄우는 일(Vercel Sandbox 어댑터)은 13단계의 남은 몫으로 둔다.

1. **환경은 따로 있는 객체이고 배포가 환경을 가리킨다.** 컴퓨터는 배포마다 하나(지속)이고, 그 규격이 환경이다. 같은 정의라도 배포마다
   다른 환경을 줄 수 있고, 에이전트(정의)는 환경을 가리키지 않는다. Managed Agents 가 세션을 만들 때 `agent` 와 `environment_id` 를 함께
   넘기는 것과 같은 나눔이다.
2. **세션은 그 세션이 돈 환경을 적는다**(`session.environment_id`). 배포가 연 세션은 그 배포의 환경을, 배포 없는 세션은 조직의 기본
   환경을 적는다. 마이그레이션은 지난 배포와 세션을 그 테넌트의 기본 환경으로 채운다.
3. **Managed Agents 의 칸은 이름과 모양을 그대로 두고, 우리가 더한 칸은 `computer` 하나에 따로 모은다.**

   | 칸 | 어디 것 | 모양 |
   |---|---|---|
   | `name` · `description` · 만든 때 · 고친 때 · 보관한 때 | Managed Agents | 이름 256자 · 설명 1024자 |
   | `config` | Managed Agents | `{ type: "cloud", packages?: { apt · cargo · gem · go · npm · pip }, networking: limited \| unrestricted }` |
   | `computer.resources` | 우리 | `{ vcpus }`. 메모리는 vCPU 하나에 2048MB 로 따라 정해진다(Vercel Sandbox) |
   | `computer.drives` | 우리 | 홈(읽기 · 쓰기) · 팀 공간(읽기 전용) · 프로젝트 공간(읽기 전용) 가운데 붙일 것 |
   | `computer.app_credentials` | 우리 | 쓸 수 있는 금고 줄(7b-2 의 `app_credential`): 모든 앱이거나 고른 앱 번호 |

   화면의 단락 머리에 「Managed Agents」 · 「OS Playground」 꼬리표를 달고, 원본에서도 `config` 와 `computer` 로 나뉜다. Managed Agents 로
   옮길 때 넘길 본문은 `managedAgentsBody` 가 우리 칸을 빼고 짓는다.
4. **검사는 Managed Agents 가 400 으로 막는 규칙을 그대로 옮겼다.** Limited 에서 패키지를 적으면 `allow_package_managers` 가 참이어야
   하고, 허용 호스트는 맨 호스트 이름이나 `*.example.com` 이며 스킴 · 포트 · 경로를 받지 않는다. `*.example.com` 은 `example.com` 자체를
   포함하지 않는다(`hostAllowed`). 우리가 더한 검사는 vCPU(1 이나 짝수, 8 까지)와 겹친 드라이브 · 앱이다.
5. **환경에는 버전이 없어서 배포의 컴퓨터가 어느 설정으로 떴는지를 사본으로 남긴다**(`computer.spec` 과 `booted_at`). 해시가 아니라 사본을
   두어 무엇이 바뀌었는지까지 화면에 적는다. 환경을 고치거나 배포가 다른 환경을 가리키게 되면 배포 카드가 「옛 설정」이라고 알리고, 「새
   설정으로 다시 띄우기」를 누르면 지금 설정으로 다시 뜬다. 이름과 설명만 바꾼 것은 설정이 아니다.
6. **보관과 삭제는 Managed Agents 와 같다.** 보관한 환경은 읽기만 하고 새 배포가 고르지 못하며, 이미 가리키는 배포와 세션은 그대로 간다.
   지우기는 가리키는 배포나 세션이 없을 때만 된다. 기본 환경은 보관하거나 지우지 못한다.

## 기본 환경의 네트워크는 Unrestricted 다

Console 의 만들기 양식은 Limited 에 아무것도 허용하지 않은 채로 시작하고, 새 환경 양식도 그렇게 시작한다. 그러나 조직을 만들 때 서는
기본 환경(이름 「기본」)은 Unrestricted 로 두었다.

- 지금 컴퓨터(로컬 어댑터)는 네트워크를 막지 않는다. 에이전트는 npm 을 받고 앱의 MCP 서버를 부르며 웹을 읽는다. 기본 환경이 「Limited ·
  허용 없음」을 적으면 기록이 실제와 어긋난다. 이 결정의 목적이 「어느 세션이 어떤 설정으로 돌았는지」를 남기는 것이라 기록은 실제와 맞아야
  한다.
- 13단계에서 샌드박스 어댑터가 네트워크를 지키기 시작하는 날, 기본 환경이 Limited 면 지금까지 돌던 배포가 모두 밖에 닿지 못한다. 좁히는
  일은 사람이 환경을 고쳐서 하고, 고치면 배포 카드가 옛 설정이라고 알려 다시 띄우게 한다.
- API 도 `networking` 을 빼면 Unrestricted 로 만든다. Console 의 양식만 Limited 로 시작한다.

같은 까닭으로 기본 환경의 금고 줄은 모든 앱이고(지금 실물 차례는 연결한 앱의 토큰을 모두 싣는다), 드라이브는 셋을 모두 붙이며, vCPU 는 2 다.

## 컴퓨터 포트의 모양

커널의 `ComputerHost` 는 `start(배포, 설정, 있던 컴퓨터)` → 일할 자리, `stop(컴퓨터)` 둘이다. 장부에 적는 일(배포마다 한 줄, 뜬 환경 ·
설정 · 때 · 상태)은 어댑터가 아니라 `computers.ts` 가 한다.

| 동작 | 언제 | 뜬 설정 |
|---|---|---|
| 세우기 | 고용할 때(`fresh`) | 지금 환경의 설정 |
| 이어 쓰기 | 배포의 세션을 열 때. 멈춰 있으면 다시 켠다 | 뜬 설정 그대로(지속 샌드박스가 스냅숏에서 이어 뜨는 것과 같다) |
| 다시 띄우기 | 사람이 「새 설정으로 다시 띄우기」를 누를 때(`fresh`) | 지금 환경의 설정 |
| 멈추기 | 배포를 보관할 때 | 그대로 남는다 |

로컬 어댑터는 고용할 때 펼친 홈 폴더를 그대로 자리로 쓰고, 세우기도 멈추기도 폴더를 건드리지 않는다. 네트워크 · 패키지 · 자원 · 드라이브 ·
금고 줄은 **기록만 하고 지키지 않으며**, 주석과 환경 양식의 맨 위 한 곳에 그렇게 적었다. 배포 카드마다 같은 글이 서던 줄은 화면 글 검토에서 걷었다. 배포 없는 세션은 컴퓨터를
세우지 않고 세션마다 쓰고 버리는 작업 폴더에서 일한다. Vercel Sandbox 로 옮겨지는지는 `docs/findings.md` 의 「Vercel Sandbox 로 옮길 수
있는지」에 문서로 확인한 것을 적었다.

## 테넌트를 읽는 자리

12단계가 프로세스 전역 테넌트(`config.tenantId`)를 요청마다의 행위자로 옮기고 있다. 새 코드는 지금 방식을 그대로 쓰되, `environments.ts` 와
`computers.ts` 가 테넌트를 읽는 자리를 `tenantOf` 하나로 모아 그 함수만 고치면 되게 했다.

## 아직 하지 않은 것

- **샌드박스 어댑터**: `Sandbox.create({ name: 배포 번호, networkPolicy, resources, mounts })` 로 세우고 지속 샌드박스의 스냅숏으로 이어 쓰는
  어댑터는 13단계의 남은 몫이다. 그때 네트워크 · 패키지 · 자원 · 드라이브가 지켜진다.
- **금고 줄을 지키기**: 커널이 지킨다. 세션 · 배포에 묶인 부름은 그 세션이 도는 설정(배포의 세션은 컴퓨터가 뜬 설정)의 금고 줄에 있는 앱의
  토큰만 싣는다. 샌드박스로 옮기면 Vercel 의 자격 증명 중계(네트워크 정책의 머리 넣기)로 토큰을 샌드박스 밖에 둔 채 허용한 앱에만 싣는 길이 있다.
- **세션마다의 설정 기록**: 배포의 세션은 열 때 컴퓨터가 뜬 환경 · 설정의 지문 · 뜬 때를 사건이 아니라 세션 기록의 머리에 남기고, 세션 곁칸이
  그것을 보인다. 둘 다 `2026-11-05-배포한-창에서-앱이-깨지는-자리를-장부와-DB-잠금과-열쇠-꾸러미로-막는다.md` 에 있다.
- **Managed Agents 의 `metadata` 와 `scope`**: 환경 객체에 있지만 아직 쓸 곳이 없어 두지 않았다.
