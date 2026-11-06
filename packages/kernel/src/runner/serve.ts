import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

import { executeTurn, type RunnerTurn } from "./execute";
import type { SdkQuery } from "./sdk";
import { decodeToRunner, encodeLine } from "./wire";

/**
 * 실행기 프로세스가 연결 하나를 맡는다. 첫 말(`start`)의 명세로 차례를 열고, 그 뒤의 말은 그 차례에 넘긴다. 차례가 끝나면 끝난다.
 *
 * ⚠ 모르는 줄은 버린다. 서버가 입력을 닫으면(서버가 차례를 버렸으면) SDK 를 멈춘다.
 */
export const serve = async (input: Readable, write: (line: string) => void, sdk: SdkQuery, env: Readonly<Record<string, string | undefined>>): Promise<void> =>
{
    const lines = createInterface({ input });
    let turn: RunnerTurn | undefined;
    let started: (() => void) | undefined;
    const opened = new Promise<void>((resolve) =>
    {
        started = resolve;
    });

    lines.on("line", (line) =>
    {
        const message = decodeToRunner(line);

        if (message === undefined)
        {
            return;
        }

        if (message.type === "start")
        {
            turn ??= executeTurn(message.spec, env, (out) => write(encodeLine(out)), sdk);
            started?.();

            return;
        }

        turn?.deliver(message);
    });

    const closed = new Promise<void>((resolve) => lines.on("close", resolve));

    await Promise.race([opened, closed]);

    if (turn === undefined)
    {
        return;
    }

    void closed.then(() => turn?.deliver({ type: "interrupt" }));

    await turn.done;
    lines.close();
};
