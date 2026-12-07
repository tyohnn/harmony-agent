import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
    resolve: {
        alias: {
            "@/": fileURLToPath(new URL("./src/", import.meta.url)),
        },
    },
    test: {
        // ⚠ e2e/ 는 Playwright 소관이다. 제외하지 않으면 vitest 가 .spec.ts 를 집어 실패한다
        include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
        exclude: ["node_modules", ".next", "e2e"],
        passWithNoTests: true,
        globals: false,
    },
});
