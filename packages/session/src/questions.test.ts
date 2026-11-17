import { describe, expect, it } from "vitest";

import type { SessionEvent } from "./events";
import { joinAnswer, questionsOf, withAnswers } from "./questions";
import { fold, pendingQuestion } from "./view";

const QUESTIONS = [{ question: "어느 날짜 라이브러리를 쓸까요?", header: "라이브러리", multiSelect: false, options: [{ label: "date-fns", description: "가볍다" }, { label: "dayjs", description: "작다" }] }];

const started: SessionEvent = { kind: "session.started", sessionId: "s1", model: "m", cwd: "/w", tools: ["AskUserQuestion"], permissionMode: "default" };
const said: SessionEvent = { kind: "user.said", text: "날짜 고쳐 줘", by: { userId: "u1", name: "연" } };
const called: SessionEvent = { kind: "tool.called", toolUseId: "t1", name: "AskUserQuestion", input: { questions: QUESTIONS } };
const asked: SessionEvent = { kind: "question.asked", requestId: "q1", toolUseId: "t1", questions: QUESTIONS };

describe("에이전트의 객관식 질문", () =>
{
    it("질문이 오면 질문 카드가 서고 세션은 사람의 답을 기다린다. 그 턴을 시작한 사람이 답한다", () =>
    {
        const view = fold([started, said, called, asked]);

        expect(view.status).toBe("waiting");
        expect(pendingQuestion(view)).toMatchObject({ kind: "question", requestId: "q1", questions: QUESTIONS, startedBy: { userId: "u1" } });
    });

    it("답하면 카드에 답이 서고 도구 호출이 다시 실행된다. 건너뛴 질문도 카드를 거둔다", () =>
    {
        const view = fold([started, said, called, asked, { kind: "question.answered", requestId: "q1", answers: { [QUESTIONS[0]!.question]: "dayjs" } }]);

        expect(pendingQuestion(view)).toBeUndefined();
        expect(view.status).toBe("running");
        expect(view.turns.find((turn) => turn.kind === "question")).toMatchObject({ answers: { "어느 날짜 라이브러리를 쓸까요?": "dayjs" } });

        const skipped = fold([started, said, called, asked, { kind: "question.answered", requestId: "q1", answers: {}, skipped: true }]);

        expect(skipped.turns.find((turn) => turn.kind === "question")).toMatchObject({ skipped: true });
    });

    it("멈추면 답하지 않은 질문 카드를 거둔다", () =>
    {
        const view = fold([started, said, called, asked, { kind: "turn.interrupted" }]);

        expect(view.turns.some((turn) => turn.kind === "question")).toBe(false);
    });

    it("도구 입력에서 질문을 꺼내고, 선택한 보기와 「기타」 텍스트를 쉼표로 이어 SDK 의 answers 에 담는다", () =>
    {
        expect(questionsOf({ questions: QUESTIONS })).toEqual(QUESTIONS);
        expect(questionsOf({ questions: "x" })).toEqual([]);
        expect(joinAnswer(["date-fns", "dayjs"], " luxon ")).toBe("date-fns, dayjs, luxon");
        expect(joinAnswer([], " ")).toBeUndefined();
        expect(withAnswers({ questions: QUESTIONS }, { q: "a" })).toEqual({ questions: QUESTIONS, answers: { q: "a" } });
    });
});
