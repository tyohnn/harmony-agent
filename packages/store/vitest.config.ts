import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        include: ["src/**/*.test.ts"],
        // ⚠ Postgres 계약은 테스트마다 표를 비우므로 파일 하나 안에서 차례대로 실행된다
        fileParallelism: false,
    },
});
