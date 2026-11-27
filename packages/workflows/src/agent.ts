import type { Json } from "./json";
import type { Outcome } from "./node";

/**
 * 에이전트에게 맡긴 일(`ctx.agent`)의 결과 읽기(2026-11-27). 커널이 기다림의 답으로 적은 값을 코드가 받을 결과로 읽는다.
 * 커널(이 프로세스의 노드)과 창의 durable 워크플로가 함께 쓴다. 몸에 커널을 들이지 않으려고 도메인에 둔다.
 */
const failure = (code: string, message: string): Outcome => ({ ok: false, error: { code, message } });

const isRecord = (value: Json | undefined): value is { readonly [key: string]: Json } => typeof value === "object" && value !== null && !Array.isArray(value);

/** 코드가 받을 결과를 기다림의 답으로 적는다 */
export const agentAnswer = (outcome: Outcome): Json =>
    (outcome.ok ? { ok: true, value: outcome.value } : { ok: false, error: { code: outcome.error.code, message: outcome.error.message } });

/** 기다림의 답을 코드가 받을 결과로 읽는다. 답이 없으면 기한(`LIMITS.agentMs`, 1시간)이 지난 것이다 */
export const agentOutcome = (answer: Json | undefined): Outcome =>
{
    if (answer === undefined)
    {
        // ux-writing: 워크플로 코드와 실행 기록이 받는 오류
        return failure("timeout", "에이전트가 1시간 안에 일을 끝내지 못했어요. 일을 작게 나눠 맡기거나 그 스레드에서 무엇이 막혔는지 확인해 주세요.");
    }

    if (isRecord(answer) && answer.ok === true)
    {
        return { ok: true, value: answer.value ?? null };
    }

    const error = isRecord(answer) ? answer.error : undefined;

    return isRecord(error) && typeof error.code === "string" && typeof error.message === "string"
        ? failure(error.code, error.message)
        : failure("agent_failed", "에이전트가 일을 끝내지 못했어요. 다시 실행해 주세요.");
};

/** 에이전트의 마지막 답을 `bytes`(UTF-8) 안으로 자른다. 잘랐으면 끝에 표시를 붙인다. 글자 하나를 가운데에서 끊지 않는다 */
export const clipAnswer = (text: string, bytes: number): string =>
{
    const encoder = new TextEncoder();
    if (encoder.encode(text).length <= bytes)
    {
        return text;
    }

    const mark = "…(잘림)";
    const room = bytes - encoder.encode(mark).length;
    let used = 0;
    let end = 0;

    for (const char of text)
    {
        const size = encoder.encode(char).length;
        if (used + size > room)
        {
            break;
        }

        used += size;
        end += char.length;
    }

    return `${text.slice(0, end)}${mark}`;
};
