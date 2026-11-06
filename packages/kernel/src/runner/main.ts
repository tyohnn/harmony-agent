import { query } from "@anthropic-ai/claude-agent-sdk";

import { serve } from "./serve";

/**
 * 실행기 프로세스의 입구(실행 구조 C-1). 로컬 어댑터(`local.ts`)가 `node --import tsx` 로 띄운다. 차례 하나를 돌고 끝난다.
 *
 * ⚠ stdout 은 연결만 쓴다. 다른 글이 섞이면 서버가 말로 읽지 못하므로 `console.log` · `info` · `debug` 를 stderr 로 돌린다.
 */
console.log = console.error;
console.info = console.error;
console.debug = console.error;

// ⚠ 끝낼 때는 stdout 을 다 비운 뒤에 나간다. 관에 쓴 말은 비동기로 나가서 곧바로 나가면 끝(`end`)이 잘린다
void serve(process.stdin, (line) => process.stdout.write(line), query, process.env).then(() => process.stdout.write("", () => process.exit(0)), (error: unknown) =>
{
    console.error("[runner] 실행기가 멈췄어요", error);
    process.exit(1);
});
