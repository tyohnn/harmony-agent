/**
 * 리뷰에서 사람이 거듭 짚던 규칙을 기계가 막는 자리다. 일부러 좁게 둔다. 문체나 취향은 넣지 않고,
 * 어기면 사고가 나거나 규약이 무너지는 것만 넣는다.
 *
 *   npm run lint                                        # 저장소 전체(turbo lint)
 *   npx turbo lint --filter=@os-playground/shell        # 한 곳만
 *   npx turbo lint --force -- --prune-suppressions      # 고쳐서 줄어든 장부를 깎는다
 *
 * ⚠ **이미 있던 위반은 워크스페이스마다 `eslint-suppressions.json` 이 들고 있다.** 규칙은 모두 오류이고, 그 장부에
 *    적힌 자리만 통과한다. 경고로 두지 않은 것은 노란 줄이 쌓여도 아무도 읽지 않아서다. 새 위반은 그 자리에서 빨강이 되고,
 *    고쳐서 줄어든 장부는 위의 `--prune-suppressions` 로 깎는다. 장부를 늘리는 `--suppress-all` 은 규칙을 처음 들일
 *    때만 쓴다.
 * ⚠ **떠 있는 Promise 검사는 타입 정보를 읽는다.** 저장소를 한 프로세스로 돌리면 메모리가 넘쳐서 워크스페이스마다
 *    따로 돌고, 바뀌지 않은 워크스페이스는 turbo 캐시가 건너뛴다. ESLint 자체의 `--cache` 는 쓰지 않는다. 그 캐시는
 *    파일 내용만 보므로 의존 패키지의 함수가 Promise 를 돌려주게 바뀌어도 부르는 쪽 결과를 그대로 꺼낸다.
 */

import tseslint from "typescript-eslint";

import { LAYER } from "./packages/shared/scripts/check-dependencies.mjs";

const SOURCE = ["{apps,packages}/*/src/**/*.{ts,tsx}"];
const TESTS = ["**/*.test.{ts,tsx}", "**/e2e/**", "**/testing/**", "**/test/**"];

/**
 * 도메인 패키지는 순수 규칙이 사는 자리다(루트 CLAUDE.md 「작업 순서」 4번). 실패는 값으로 돌려주고 시각은
 * 포트에서 받으므로 `throw` · `Date.now()` · 인자 없는 `new Date()` 를 쓰지 않는다. 층 표에서 읽는다.
 */
const DOMAIN_SOURCE = Object.entries(LAYER)
    .filter(([, layer]) => layer === "domain")
    .map(([name]) => `packages/${name.replace(/^@[^/]+\//, "")}/src/**/*.{ts,tsx}`);

/**
 * 막는 import. 메시지가 곧 고치는 법이다.
 *
 * ⚠ 아이콘은 `@os-playground/ui/icons` 와 `packages/blocks/src/icons` 가 라이브러리를 감싸는 자리라 그 둘은 뺀다.
 */
const ZOD_MESSAGE = "검증은 Effect Schema 로 합니다(루트 CLAUDE.md 「코드 스타일」).";
const ZOD = { name: "zod", message: ZOD_MESSAGE };
const ZOD_SUBPATHS = { group: ["zod/*"], message: ZOD_MESSAGE };
const ICONS = {
    group: [
        "lucide-react",
        "@hugeicons/*",
        "react-icons",
        "react-icons/*",
        "@heroicons/*",
        "@tabler/icons-react",
        "@radix-ui/react-icons",
        "@phosphor-icons/*",
    ],
    message: "아이콘은 `@os-playground/ui/icons` 의 의미 이름으로 부릅니다. 맞는 이름이 없으면 디자인 시스템에 이름을 더합니다.",
};
const UNSTABLE_CACHE = {
    name: "next/cache",
    importNames: ["unstable_cache"],
    message: "앱은 cacheComponents 를 켰습니다. `\"use cache\"` 와 `cacheLife` · `cacheTag` 를 씁니다.",
};

/** cacheComponents 아래에서 next build 가 거절하는 라우트 설정이다. 빌드까지 가지 않고 여기서 막는다 */
const ROUTE_SEGMENT_CONFIG = {
    selector: "ExportNamedDeclaration > VariableDeclaration > VariableDeclarator[id.name=/^(dynamic|revalidate|fetchCache)$/]",
    message: "cacheComponents 아래에서는 라우트 설정을 쓰지 않습니다. `\"use cache\"` 와 `connection()` 으로 바꿉니다.",
};

export default tseslint.config(
    {
        ignores: [
            "**/node_modules/**",
            "**/.next/**",
            "**/dist/**",
            "**/.turbo/**",
            "**/next-env.d.ts",
                // tyohnn 이 내려준 원본이다. 손으로 고치지 않는 자리라 잴 것도 없다
            "packages/ui/src/components/**",
            "packages/ui/src/blocks/**",
        ],
    },
    {
        files: SOURCE,
        languageOptions: {
            parser: tseslint.parser,
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
        plugins: { "@typescript-eslint": tseslint.plugin },
        linterOptions: { reportUnusedDisableDirectives: "error" },
        rules: {
            // Promise 를 await 없이 두면 실패가 아무 데도 닿지 않는다. 일부러 띄우는 자리는 `void` 를 붙인다
            "@typescript-eslint/no-floating-promises": ["error", { ignoreVoid: true }],
            "no-restricted-imports": ["error", { paths: [ZOD, UNSTABLE_CACHE], patterns: [ICONS, ZOD_SUBPATHS] }],
        },
    },
    {
        // ⚠ 아래 예외 블록들보다 앞에 둔다. flat config 는 뒤 블록이 같은 규칙을 통째로 덮으므로, 뒤에 두면 ui 의
        //    테스트에 아이콘 제한이 다시 붙는다
        files: TESTS,
        rules: {
            "no-restricted-imports": ["error", { paths: [ZOD, UNSTABLE_CACHE], patterns: [ICONS, ZOD_SUBPATHS] }],
        },
    },
    {
        // 아이콘 라이브러리를 감싸 의미 이름을 내주는 자리다. ui 는 tyohnn 이 내려준 것이고, blocks 의 `icons/` 는 ui 에
        // 이름이 없는 글리프를 같은 규격으로 그린다
        files: ["packages/ui/src/**", "packages/blocks/src/icons/**"],
        rules: {
            "no-restricted-imports": ["error", { paths: [ZOD, UNSTABLE_CACHE], patterns: [ZOD_SUBPATHS] }],
        },
    },
    {
        // 시스템 도구를 Agent SDK 에 넘기는 커널 어댑터 한 파일이다. SDK 의 `tool()` 이 입력 모양을 zod 로 받는다. zod 의 모양은
        // Effect Schema 에서 옮겨 만들고, 들어온 값은 Effect Schema 로 다시 확인한다. 다른 파일에는 예외를 넓히지 않는다
        // (`docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 2번)
        files: ["packages/kernel/src/system-tools/sdk.ts"],
        rules: {
            "no-restricted-imports": ["error", { paths: [UNSTABLE_CACHE], patterns: [ICONS] }],
        },
    },
    {
        files: ["{apps,packages}/*/src/app/**/*.{ts,tsx}"],
        rules: { "no-restricted-syntax": ["error", ROUTE_SEGMENT_CONFIG] },
    },
    // 도메인 패키지가 아직 없으면 이 블록을 두지 않는다. 빈 `files` 는 ESLint 가 설정 오류로 막는다
    ...(DOMAIN_SOURCE.length === 0 ? [] : [
        {
            files: DOMAIN_SOURCE,
            ignores: TESTS,
            rules: {
                "no-restricted-syntax": [
                    "error",
                    {
                        selector: "ThrowStatement",
                        message: "도메인 패키지는 던지지 않습니다. Effect.fail 이나 Result 로 돌려줍니다.",
                    },
                    {
                        selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
                        message: "도메인 패키지는 시각을 직접 읽지 않습니다. 시각 포트나 인자로 받습니다.",
                    },
                    {
                        selector: "NewExpression[callee.name='Date'][arguments.length=0]",
                        message: "도메인 패키지는 시각을 직접 읽지 않습니다. 시각 포트나 인자로 받습니다.",
                    },
                ],
            },
        },
    ]),
);
