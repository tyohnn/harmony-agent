/**
 * `pr-check.mjs` 가 읽는 이 저장소의 설정이다. dev-playbook 의 예시에서 받아 이 저장소의 값으로 채웠다.
 *
 * 값이 없는 칸(null)은 그 검사를 쓰지 않는다는 뜻이고, 표에는 「이 저장소는 쓰지 않음」이 통과로 남는다.
 * 빈칸으로 두지 않는 까닭은 보는 사람이 「안 돌렸는지 쓰지 않는지」 알 수 없게 되기 때문이다.
 *
 * 형태
 *
 *   baseBranch   PR 이 향하는 브랜치. 바뀐 파일은 이것과 견준다(예: "origin/main")
 *   runner       "turbo"  Turborepo 모노레포. typecheck · test · build 를 `turbo run --affected` 로 돈다
 *   stack        계약 테스트와 e2e 가 붙는 로컬 스택. 포트가 모두 열려 있어야 시작한다. 꺼져 있으면 `pr-check-stack.mjs` 가 띄운다
 *                ownerUrl: 마이그레이션과 시드를 대조할 소유자 접속, pgFrom: pg 를 빌려 올 워크스페이스,
 *                roles: 앱 이름 → 접속 롤(시드가 닿는 앱을 고를 때 쓴다)
 *   e2e.apps     e2e 가 있는 앱. dir: 앱 폴더, ports: Playwright 가 쓰는 포트(비어 있어야 시작)
 *   skeleton     `skeleton-check.mjs` 가 재는 앱. 키는 `--app` 에 넘기는 이름이고 name · dir · 들어오는 시드 계정(email · password)을 둔다
 *   rehearsal    마이그레이션 리허설(`migration-rehearsal.mjs`). 원격의 가린 데이터에 이번 PR 의 마이그레이션을 미리 붓는다.
 *                projectRef: 데이터를 받을 원격 Supabase 프로젝트(운영이 아니라 운영과 같은 마이그레이션을 받는 스테이징 · 브랜치),
 *                structureOnlySchemas: 행을 받지 않고 모양만 세울 스키마. 쓰지 않으면 null
 *   e2eBudget    e2e 테스트 수의 장부. command: 장부와 견주는 검사, budget: 장부 파일(기준 브랜치와 합계를 견준다). 쓰지 않으면 null
 *   vercel       Vercel 로 배포하면 프로젝트 id 를 적는다. 쓰지 않으면 null
 *   icons        화면이 디자인 시스템의 아이콘만 쓰게 하려면 직접 부르면 안 되는 라이브러리를 적는다
 *   copy         화면 글 검사기
 *   screens      화면 파일을 가르는 무늬. 아이콘과 화면 글 검사가 이것으로 바뀐 화면 파일을 고른다
 */

export default {
    baseBranch: "origin/main",
    runner: "turbo",

    // Supabase 로컬 스택(5442x 대역). DB 와 API 게이트웨이 두 포트다
    stack: {
        ports: [54422, 54421],
        startHint: "`npx supabase start -x realtime,imgproxy,mailpit,studio,edge-runtime,logflare,vector,supavisor,postgres-meta` 로 띄운 뒤",
        ownerUrl: "postgresql://postgres:postgres@127.0.0.1:54422/postgres",
        pgFrom: "packages/adapters-postgres",
        roles: {
            "@os-playground/web": "web_app",
            "@os-playground/agent": "agent_app",
        },
    },

    e2e: {
        apps: {
            // 두 앱 모두 닫힌 서버(배포 모양)와 열린 서버(ALLOW_LOCAL_ACCOUNTS=1)를 함께 띄운다
            "@os-playground/web": { dir: "apps/web", ports: [3800, 3801] },
            "@os-playground/agent": { dir: "apps/agent", ports: [3810, 3811] },
        },
    },

    // e2e 는 아래층이 볼 수 없는 것만 둔다(`.claude/rules/testing.md`). 테스트가 늘면 장부를 손으로 고쳐야 지나간다
    e2eBudget: {
        command: ["node", "packages/shared/scripts/check-e2e.mjs"],
        budget: "packages/shared/scripts/e2e-budget.json",
    },

    // 기다리는 얼굴과 채운 화면의 틀을 견주는 검사(`scripts/skeleton-check.mjs`). pr:check 에는 들지 않고 규약 점검이 부른다
    skeleton: {
        apps: {
            web: { name: "@os-playground/web", dir: "apps/web", email: "kim@example.test", password: "os-playground-local" },
            agent: { name: "@os-playground/agent", dir: "apps/agent", email: "ops@example.test", password: "os-playground-local" },
        },
    },

    // 원격 스테이징을 세우면 { projectRef: "<ref>", structureOnlySchemas: [] } 를 적는다. 그 전까지 리허설 칸은 「쓰지 않음」이다
    rehearsal: null,

    // Vercel 프로젝트를 이으면 dev-playbook 의 예시대로 { org, projects: { "<워크스페이스>": "<프로젝트 id>" }, nodeMajor } 를 적는다
    vercel: null,

    // 화면은 `@os-playground/ui/icons` 의 의미 이름만 부른다. 아이콘 라이브러리는 packages 안에서만 import 한다
    icons: {
        libraries: ["lucide-react", "@hugeicons/[^\"']*", "react-icons[^\"']*", "@phosphor-icons/[^\"']*"],
        hint: "`@os-playground/ui/icons` 의 의미 이름",
    },

    copy: { command: ["node", ".claude/skills/ux-writing/scripts/scan-copy.mjs"] },

    screens: {
        pattern: "^(apps\\/[^/]+\\/src)\\/.+\\.tsx?$",
        copyPattern: "^(apps\\/[^/]+\\/src)\\/.+\\.(tsx?|mdx)$",
        dirs: ["apps"],
    },
};
