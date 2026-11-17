#!/usr/bin/env node
/**
 * 샌드박스에 넣는 실행기 번들을 만든다(실행 구조 C-6). `packages/kernel/src/runner/main.ts` 와 그것이 호출하는 파일을 ESM 한 파일로 번들하고,
 * Agent SDK 만 묶지 않는다. SDK 는 제 패키지 옆의 실행 파일(플랫폼별 `claude`)을 실행하므로 샌드박스 안에서 npm 으로 깐다.
 *
 *   node scripts/build-runner.mjs            # packages/kernel/dist/runner/{runner.mjs,runner.json}
 *
 * ⚠ 셸의 빌드(`apps/shell` 의 `build`)가 먼저 호출한다. Vercel 함수에는 저장소의 원본이 없어서 서버가 이 번들을 읽어 샌드박스에 쓴다(`runner/bundle.ts`).
 * ⚠ `runner.json` 에 번들의 해시와 SDK 의 버전을 적는다. 샌드박스 어댑터는 해시가 다를 때만 번들을 다시 넣고 SDK 를 다시 깐다.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const kernel = join(root, "packages", "kernel");
const out = join(kernel, "dist", "runner");
const sdk = JSON.parse(readFileSync(join(kernel, "package.json"), "utf8")).dependencies["@anthropic-ai/claude-agent-sdk"];

const result = await build({
    entryPoints: [join(kernel, "src", "runner", "main.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22",
    // ⚠ `bufferutil` · `utf-8-validate` 는 `ws` 가 있으면 쓰는 선택 의존이다(없어도 실행된다). 묶지 않고 두면 `require` 가 실패해 `ws` 가 JS 로 실행된다
    external: ["@anthropic-ai/claude-agent-sdk", "bufferutil", "utf-8-validate"],
    // ⚠ ESM 번들 안에서 CommonJS 의존이 `require` 를 호출하면 깨진다. 번들 헤더에 `require` 를 세운다
    banner: { js: "import { createRequire as __osCreateRequire } from 'node:module'; const require = __osCreateRequire(import.meta.url);" },
    write: false,
    logLevel: "warning",
});
const code = result.outputFiles[0].contents;
const hash = createHash("sha256").update(code).update(sdk).digest("hex").slice(0, 16);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "runner.mjs"), code);
writeFileSync(join(out, "runner.json"), `${JSON.stringify({ hash, sdk }, null, 4)}\n`);
console.log(`실행기 번들: ${join("packages", "kernel", "dist", "runner", "runner.mjs")} (${Math.round(code.length / 1024)}KB, ${hash}, SDK ${sdk})`);
