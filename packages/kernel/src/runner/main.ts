import { query } from "@anthropic-ai/claude-agent-sdk";

import { runGate } from "./browser-gate";
import { serve } from "./serve";

/**
 * 실행기 프로세스의 입구(실행 구조 C-1). 로컬 어댑터(`local.ts`)가 `node --import tsx` 로 실행한다. 턴 하나를 실행하고 끝난다.
 *
 * ⚠ stdout 은 연결만 쓴다. 다른 출력이 섞이면 서버가 말로 읽지 못하므로 `console.log` · `info` · `debug` 를 stderr 로 실행한다.
 * ⚠ 첫 인자가 `browser-gate` 면 실행기가 아니라 브라우저 스트림의 문지기(13b, `browser-gate.ts`)로 실행된다. 같은 번들(`runner.mjs`)을 샌드박스에 한 번만
 *    실으려고 입구를 함께 둔다. 문지기는 턴과 상관없이 샌드박스가 켜져 있는 동안 산다.
 */
console.log = console.error;
console.info = console.error;
console.debug = console.error;

if (process.argv[2] === "browser-gate")
{
    void runGate(process.env).then((gate) => console.error(`[browser-gate] ${gate.port} 에서 기다려요`), (error: unknown) =>
    {
        console.error("[browser-gate] 문지기를 실행하지 못했어요", error);
        process.exit(1);
    });
}
else
{
    // ⚠ 끝낼 때는 stdout 을 다 비운 뒤에 나간다. 관에 쓴 말은 비동기로 나가서 곧바로 나가면 끝(`end`)이 잘린다
    void serve(process.stdin, (line) => process.stdout.write(line), query, process.env).then(() => process.stdout.write("", () => process.exit(0)), (error: unknown) =>
    {
        console.error("[runner] 실행기가 멈췄어요", error);
        process.exit(1);
    });
}
