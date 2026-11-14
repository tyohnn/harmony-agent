import { spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { messageQueue, type RunnerHost } from "./host";
import { decodeFromRunner, encodeLine, type FromRunner } from "./wire";

/**
 * 로컬 실행기 어댑터(실행 구조 C-1). 턴마다 자식 프로세스 하나를 띄워 `runner/main.ts` 를 실행하고, stdio 의 줄마다 JSON 으로 말한다.
 *
 * ⚠ **실행기는 TS 그대로 `tsx` 로 실행된다.** 커널은 빌드하지 않는 패키지이고, 창의 번들 밖에서 저장소의 원본을 읽는다(`config.root`).
 * ⚠ **자식 프로세스의 환경은 서버가 선택한 것(`host.ts` 의 `runnerEnv`)과 그 턴의 대리 키다**(C-5). `os` 서버는 키 없이 stdio 의 연결로 잇는다(`link-mcp.ts`). 모델의 진짜 키는 가지 않는다(`KERNEL_TURN_PROXY=off` 만 옛 길로 준다). 명세에는 싣지 않는다.
 * ⚠ 실행기의 stderr 는 서버의 stderr 로 흘린다. stdout 은 연결만 쓴다(`main.ts` 가 `console.log` 를 stderr 로 실행한다).
 * ⚠ 어댑터 선택하기(`KERNEL_RUNNER`)는 `select.ts` 의 `runnerHost` 에 있다.
 */
export const RUNNER_ENTRY = join("packages", "kernel", "src", "runner", "main.ts");

/** 연결을 닫은 뒤 실행기가 스스로 나가기를 기다리는 시간 */
const CLOSE_GRACE_MS = 5000;

/** 자식 프로세스로 실행되는 실행기. `entry` 는 테스트가 가짜 SDK 로 실행되는 입구를 넣을 때 쓴다 */
export const processHost = (root: string, entry: string = join(root, RUNNER_ENTRY)): RunnerHost => ({
    open: (_seat, env) =>
    {
        const queue = messageQueue<FromRunner>();
        // ⚠ 환경은 받은 것만 준다. 창(Next)의 타입은 `NODE_ENV` 를 늘 있는 칸으로 두므로 지금 프로세스의 값을 함께 싣는다
        const childEnv: NodeJS.ProcessEnv = { ...env, NODE_ENV: process.env.NODE_ENV };
        const child = spawn(process.execPath, ["--import", "tsx", entry], { cwd: root, env: childEnv });
        const lines = createInterface({ input: child.stdout });

        lines.on("line", (line) =>
        {
            const message = decodeFromRunner(line);

            if (message === undefined)
            {
                console.warn(`[kernel] 실행기가 모르는 말을 보냈어요: ${line.slice(0, 200)}`);

                return;
            }

            queue.push(message);
        });
        child.stderr.pipe(process.stderr);
        lines.on("close", queue.end);
        child.on("error", (error: Error) =>
        {
            console.error("[kernel] 실행기를 띄우지 못했어요", error);
            queue.end();
        });
        // ⚠ 서버가 실행기의 입력을 닫은 뒤에 쓰면 EPIPE 가 난다. 끝난 실행기에 보내는 말은 버린다
        child.stdin.on("error", () => undefined);

        return {
            send: (message) =>
            {
                if (child.stdin.writable)
                {
                    child.stdin.write(encodeLine(message));
                }
            },
            received: queue.items,
            // ⚠ 입력을 닫으면 실행기는 턴을 마치고 나간다. 멈춰 서서 나가지 않으면 잠시 뒤에 끝낸다. 서버가 그 타이머 때문에 기다리지 않게 한다
            close: () =>
            {
                child.stdin.end();
                queue.end();

                if (child.exitCode === null && child.signalCode === null)
                {
                    const timer = setTimeout(() => child.kill("SIGTERM"), CLOSE_GRACE_MS);

                    timer.unref();
                    child.once("exit", () => clearTimeout(timer));
                }
            },
        };
    },
});

