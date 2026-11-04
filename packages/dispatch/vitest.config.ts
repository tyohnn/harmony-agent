import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        include: ["src/**/*.test.ts"],
        globals: false,
        // 골격만 선 커밋에서도 turbo test 가 초록이어야 한다
        passWithNoTests: true,
    },
});
