/**
 * `pr-check.mjs` 가 읽는 이 저장소의 설정이다. scaffold 의 버전에서 받아 이 저장소의 값으로 채웠다.
 *
 * 값이 없는 칸(null)은 그 검사를 쓰지 않는다는 뜻이고, 표에는 「이 저장소는 쓰지 않음」이 통과로 남는다.
 * 빈칸으로 두지 않는 이유는 보는 사람이 「안 실행했는지 쓰지 않는지」 알 수 없게 되기 때문이다.
 *
 * 형태
 *
 *   baseBranch   PR 이 향하는 브랜치. 바뀐 파일은 이것과 견준다(예: "origin/main")
 *   runner       "turbo"  Turborepo 모노레포. typecheck · test · build 를 `turbo run --affected` 로 실행된다
 *   stack        계약 테스트와 e2e 가 붙는 로컬 DB. 포트가 모두 열려 있어야 시작한다
 *                kind: "postgres" 면 Supabase 스택 대신 start(명령)가 빈 DB 를 세우고 env 를 검사에 싣는다(`pr-check-stack.mjs`)
 *                ownerUrl: 소유자 접속, pgFrom: pg 를 빌려 올 워크스페이스
 *   e2e.apps     e2e 가 있는 앱. dir: 앱 폴더, ports: Playwright 가 쓰는 포트(비어 있어야 시작)
 *   skeleton     `skeleton-check.mjs` 가 재는 앱. 키는 `--app` 에 넘기는 이름이고 name · dir · 들어오는 시드 계정(email · password)을 둔다
 *   rehearsal    마이그레이션 리허설(`migration-rehearsal.mjs`). 원격의 가린 데이터에 이번 PR 의 마이그레이션을 미리 붓는다
 *   e2eBudget    e2e 테스트 수의 예외 목록. command: 예외 목록과 견주는 검사, budget: 예외 목록 파일
 *   tapes        녹화의 테이프가 시나리오와 맞는지. command: 낡은 테이프를 알리는 검사(`scripts/record.mjs --check`)
 *   vercel       Vercel 로 배포하면 프로젝트 id 를 적는다. 쓰지 않으면 null
 *   icons        화면이 디자인 시스템의 아이콘만 쓰게 하려면 직접 호출하면 안 되는 라이브러리를 적는다
 *   copy         화면 글 검사기
 *   screens      화면 파일을 가르는 무늬. 아이콘과 화면 글 검사가 이것으로 바뀐 화면 파일을 선택한다
 */

const DATABASE_URL = "postgres://postgres@127.0.0.1:54422/os_playground";

export default {
    baseBranch: "origin/main",
    runner: "turbo",

    // 도커 없는 로컬 Postgres(5442x 대역의 DB 자리). 검사마다 빈 DB 를 새로 세우고 마이그레이션을 모두 붓는다
    stack: {
        kind: "postgres",
        ports: [54422],
        start: ["scripts/db-local.sh"],
        startHint: "`scripts/db-local.sh`(리눅스) · `scripts/db-docker.sh`(맥 · 윈도)로 띄운 뒤",
        env: { DATABASE_URL },
        ownerUrl: DATABASE_URL,
        pgFrom: "packages/store",
    },

    e2e: {
        apps: {
            // 창은 3801 에, 함께 뜨는 본보기 앱은 3820, 가짜 깃허브는 3821, 가짜 브라우저 스트림은 3824 에 선다(`apps/shell/e2e/ports.ts`).
            // ⚠ 목록은 ports.ts 와 같아야 한다(`pr-check/ports.test.mjs`). 빠진 포트에 지난 서버가 남으면 Playwright 가 그 서버를 다시 쓴다
            "@os-playground/shell": { dir: "apps/shell", ports: [3801, 3820, 3821, 3824] },
            // 콘솔은 3831 에, 창을 3832 에, 본보기 앱을 3850 에 함께 띄운다(`apps/console/e2e/ports.ts`)
            "@os-playground/console": { dir: "apps/console", ports: [3831, 3832, 3850] },
        },
    },

    // e2e 는 아래층이 볼 수 없는 것만 둔다(`.claude/rules/testing.md`). 테스트가 늘면 예외 목록을 손으로 고쳐야 지나간다
    e2eBudget: {
        command: ["node", "packages/shared/scripts/check-e2e.mjs"],
        budget: "packages/shared/scripts/e2e-budget.json",
    },

    // 테이프가 시나리오와 맞는지(2026-11-09). 모델을 호출하지 않고 지문만 견준다. 낡았으면 에이전트가 `npm run record -- <이름>` 으로 다시 뜬다
    tapes: {
        command: ["node", "scripts/record.mjs", "--check"],
    },

    // 기다리는 얼굴과 채운 화면의 프레임을 견주는 검사(`scripts/skeleton-check.mjs`). pr:check 에는 들지 않고 규약 점검이 호출한다
    skeleton: {
        apps: {
            shell: { name: "@os-playground/shell", dir: "apps/shell", email: "me@playground.local", password: "playground" },
            console: { name: "@os-playground/console", dir: "apps/console", email: "me@playground.local", password: "playground" },
        },
    },

    // 원격 스테이징을 세우면 { projectRef: "<ref>", structureOnlySchemas: [] } 를 적는다. 그 전까지 리허설 칸은 「쓰지 않음」이다
    rehearsal: null,

    // 창은 main 만 Vercel 로 배포한다(`apps/shell/vercel.json`). 프로젝트 id 를 받으면 { org, projects, nodeMajor } 를 적는다
    vercel: null,

    // 화면은 `@os-playground/ui/icons` 의 의미 이름만 호출한다. 아이콘 라이브러리는 packages 안에서만 import 한다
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
