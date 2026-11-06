import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        include: ["src/**/*.test.ts"],
        // ⚠ 배포의 세션은 열 때 자리의 작업 폴더를 펼친다(`seats.ts`). 홈 폴더를 정하지 않은 테스트도 사람의 홈(`~/.os-playground`)에 쓰지 않게 임시 폴더로 돌린다
        env: { KERNEL_SEATS: join(tmpdir(), `os-playground-kernel-seats-${process.pid}`) },
    },
});
