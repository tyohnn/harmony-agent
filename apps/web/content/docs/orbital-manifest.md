앱이 필요한 것은 두 파일로 적습니다. **선언 파일**(`orbital.toml`)에는 이름만 적고 값은 적지 않으며, **권한 표**(`db/access.toml`)에는 표마다 업무 역할마다 할 수 있는 것을 적습니다.

## orbital.toml

Next.js 풀스택 본보기(`examples/todo-next`)입니다.

```toml orbital.toml
[[service]]
name = "web"
kind = "server"
build = "npm ci && npm run build"
start = "npm run start"
path = "/"
roles = ["member"]
auth = "required"                 # 로그인한 사람만 들어온다
public = ["/_next/static"]        # 로그인 없이 내주고 신원은 싣지 않는다

[database]
schemas = ["todo"]
migrations = "db/migrations"
roles = ["member"]
seed = "db/seed"

[auth]
methods = ["email_link"]
login_path = "/login"
```

| 칸 | 무엇 |
|---|---|
| `[[service]]` | 서비스(서버 · 정적). 빌드는 레이어가 그 commit 에서 직접 돌립니다 |
| `[[schedule]]` | 운영에서 그 시각에 레이어가 부르는 일정. cron 다섯 칸, UTC |
| `[database]` | 스키마 · 마이그레이션 · 업무 역할 · 씨앗 데이터 |
| `[auth]` | 로그인 방법. 로그인은 레이어가 맡습니다 |
| 비밀 | 레이어가 만드는 것과 밖에서 넣는 것. 이름만 적습니다 |

## db/access.toml

```toml db/access.toml
[todo.card]
member = "read write own"
```

권한의 말은 다섯입니다.

| 말 | 뜻 |
|---|---|
| `none` | 읽지도 쓰지도 못합니다 |
| `read` | 모든 행을 읽습니다 |
| `read own` | 자기 행만 읽습니다 |
| `read write` | 모든 행을 읽고 씁니다 |
| `read write own` | 자기 행만 읽고 씁니다 |

> [!IMPORTANT]
> 표마다 **모든 업무 역할**을 적어야 합니다. 행 단위 규칙을 끄려면 까닭을 적습니다(`rls = "off: 까닭"`). 문제는 찾은 것을 모두 한 번에 돌려줍니다.

## 검사하기

```bash
orbital check
orbital plan
orbital diff
```

CLI 가 폴더의 두 파일을 읽어 검사하고(`check`), 세워질 SQL 과 권한 변화의 문장을 보입니다(`plan` · `diff`).

## 레이어가 세우는 것

- **역할 계획.** 소유자, 마이그레이션, 업무 역할의 묶음, (서비스, 업무 역할)마다의 로그인. 권한은 먼저 모두 걷고 권한 표에 적힌 것만 줍니다.
- **권한 검사.** 실제 DB 의 모습이 선언과 권한 표에 정확히 같은지 봅니다. 모자라도 남아도 실패입니다.
- **역할 제한 정책.** `[auth]` 를 선언한 인스턴스에서는 표마다 `orbital_role` 정책을 두어, 신원에 없는 업무 역할의 연결이 어떤 행도 읽지 못하게 합니다. 앱의 마이그레이션은 이 이름을 쓰지 않습니다.

> [!TIP]
> 속성 테스트가 「어떤 선언이든 계획대로 세운 DB 는 검사를 통과한다」와 「권한을 하나라도 더하면 실패한다」를 잽니다. 실제 DB 테스트는 그 역할로 접속해 「다른 역할로 바꿔 타지 못한다」, 「다른 인스턴스의 database 에 접속하지 못한다」를 직접 해 봅니다.
