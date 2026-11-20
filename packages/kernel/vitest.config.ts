import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        include: ["src/**/*.test.ts"],
        // ⚠ 고용한 에이전트의 세션은 열 때 자리의 작업 폴더를 펼친다(`seats.ts`). 홈 폴더를 정하지 않은 테스트도 사람의 홈(`~/.os-playground`)에 쓰지 않게 임시 폴더로 실행한다
        // ⚠ 옛 이벤트 녹화의 재생은 커널 시험에서만 켠다(2026-11-11). 창 · e2e 의 재생은 테이프만 쓴다(`turns.ts`)
        env: { KERNEL_SEATS: join(tmpdir(), `os-playground-kernel-seats-${process.pid}`), KERNEL_EVENT_REPLAY: "on" },
    },
});
