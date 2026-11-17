import { Schema } from "effect";

/**
 * 에이전트가 사람에게 묻는 객관식 질문(클로드 코드의 `AskUserQuestion`, 2026-11-06). 승인 카드가 아니라 질문 카드로 선다.
 *
 * ⚠ **SDK 에는 `canUseTool` 로 온다.** 커널이 그 도구만 승인 질문과 나눠 `question.asked` 를 내고, 사람의 답을 도구 입력의
 *    `answers`(질문 텍스트 → 선택한 보기의 이름, 여럿이면 쉼표로 잇는다)에 담아 허락한다(`withAnswers`). 건너뛰면 그 질문을 비워 둔다.
 * ⚠ 보기 밖의 답(「기타」)은 사람이 적은 텍스트를 그대로 담는다. SDK 의 설명대로 모델에게 「기타」 보기를 따로 받지 않는다.
 * ⚠ 보기의 미리 보기(`preview`)는 아직 그리지 않는다.
 */
export const QuestionOption = Schema.Struct({
    label: Schema.String,
    description: Schema.optionalKey(Schema.String),
});

export const Question = Schema.Struct({
    question: Schema.String,
    header: Schema.optionalKey(Schema.String),
    multiSelect: Schema.optionalKey(Schema.Boolean),
    options: Schema.Array(QuestionOption),
});

export type Question = typeof Question.Type;

/** 질문 텍스트마다 사람의 답 */
export const Answers = Schema.Record(Schema.String, Schema.String);

export type Answers = typeof Answers.Type;

export const QUESTION_TOOL = "AskUserQuestion";

const decodeQuestions = Schema.decodeUnknownOption(Schema.Array(Question));

/** 도구 입력에서 질문을 꺼낸다. 모양이 맞지 않으면 빈 목록이다 */
export const questionsOf = (input: Readonly<Record<string, unknown>>): ReadonlyArray<Question> =>
{
    const decoded = decodeQuestions(input["questions"]);

    return decoded._tag === "Some" ? decoded.value : [];
};

/** 선택한 보기들을 SDK 가 받는 답 하나로 잇는다. 아무것도 선택하지 않았으면 `undefined` 다 */
export const joinAnswer = (picked: ReadonlyArray<string>, other?: string): string | undefined =>
{
    const all = [...picked, ...(other === undefined || other.trim() === "" ? [] : [other.trim()])];

    return all.length === 0 ? undefined : all.join(", ");
};

/** SDK 에 돌려줄 도구 입력. 원래 입력에 `answers` 를 더한다 */
export const withAnswers = (input: Readonly<Record<string, unknown>>, answers: Answers): Record<string, unknown> => ({ ...input, answers: { ...answers } });
