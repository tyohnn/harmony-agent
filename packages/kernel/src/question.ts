import { questionsOf } from "@os-playground/session";

import type { RunContext } from "./run";
import type { FromRunner, PermissionAnswer } from "./runner/wire";

export const DENIED = "사용자가 이 도구를 쓰지 않기로 했어요.";

const SKIPPED = "사용자가 답하지 않고 넘어갔어요.";

/**
 * 객관식 물음 하나를 사람에게 묻는다(`question.asked` → `askQuestion` → `question.answered`). 답하면 그 답을 실어 허락하고, 건너뛰거나
 * 멈추면 거절해 모델이 그 까닭을 읽는다.
 */
export const questionAnswer = async (context: RunContext, requestId: string, asked: Extract<FromRunner, { type: "permission" }>): Promise<PermissionAnswer> =>
{
    context.emit({ kind: "question.asked", requestId, toolUseId: asked.toolUseId, questions: questionsOf(asked.input) });

    const answers = await context.askQuestion(requestId);

    if (context.signal.aborted)
    {
        return { behavior: "deny", message: DENIED, interrupt: true };
    }

    const skipped = answers === undefined || Object.keys(answers).length === 0;

    context.emit({ kind: "question.answered", requestId, answers: answers ?? {}, ...(skipped ? { skipped: true } : {}) });

    return skipped ? { behavior: "deny", message: SKIPPED } : { behavior: "allow", keepRules: false, answers: { ...answers } };
};
