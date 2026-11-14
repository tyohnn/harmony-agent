// 확장을 dist/ 에 짓는다. 서비스 워커 · 설정 화면을 묶고 manifest 와 html 을 옮긴다.
//   npm run build -w @os-playground/extension   → chrome://extensions 의 「압축해제된 확장 프로그램을 로드합니다」로 dist 를 선택한다
import { cpSync, mkdirSync, rmSync } from "node:fs";

import { build } from "esbuild";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
cpSync("static", "dist", { recursive: true });

await build({
    entryPoints: { background: "src/background.ts", options: "src/options.ts" },
    outdir: "dist",
    bundle: true,
    format: "esm",
    target: "chrome120",
    minify: false,
    logLevel: "warning",
});
