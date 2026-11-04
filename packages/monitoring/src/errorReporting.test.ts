import { Effect } from "effect";
import { assert, beforeAll, describe, it } from "vitest";

import { type ErrorReport, installErrorReporting } from "./errorReporting.ts";

/**
 * 다리는 콘솔에 한 번 붙으면 프로세스가 끝날 때까지 남는다. 그래서 테스트 파일 하나가 한 번 설치하고 받은 것을 지우며
 * 쓴다. 로그는 실제 `Effect.logError` 로 남겨 Effect 의 기본 로거가 찍는 모양을 그대로 잰다.
 */
const received: Array<ErrorReport> = [];

const take = (): Array<ErrorReport> => received.splice(0, received.length);

describe("installErrorReporting", () =>
{
    beforeAll(() =>
    {
        installErrorReporting((report) => received.push(report));
    });

    it("Effect.logError 는 오류로 보고한다", () =>
    {
        Effect.runSync(Effect.logError("과금 엔진: 돌지 못했다"));

        const [report] = take();

        assert.strictEqual(report?.level, "error");
        assert.strictEqual(report?.message, "과금 엔진: 돌지 못했다");
        assert.isUndefined(report?.error);
    });

    it("문장이 아닌 값은 곁들인 자료로 싣는다", () =>
    {
        Effect.runSync(Effect.logError("청구서 메일 발송기: 설정이 빠져 줄을 집지 않았다", { missing: ["INVOICE_MAIL_FROM"] }));

        const [report] = take();

        assert.strictEqual(report?.message, "청구서 메일 발송기: 설정이 빠져 줄을 집지 않았다");
        assert.deepEqual(report?.extra, [{ missing: ["INVOICE_MAIL_FROM"] }]);
    });

    it("원인(cause)이 있으면 그 원인의 스택을 함께 보고한다", () =>
    {
        const cause = new Error("connect ECONNREFUSED");

        Effect.runSync(Effect.logError("자동화: 밀린 작업을 줍지 못했다", cause));
        Effect.runSync(Effect.fail(cause).pipe(Effect.catchCause((failure) => Effect.logError("효과가 실패했다", failure))));

        const [thrown, failed] = take();

        assert.strictEqual(thrown?.message, "자동화: 밀린 작업을 줍지 못했다");
        assert.strictEqual(thrown?.error, cause);
        // 효과의 원인은 Effect 가 글로 펼쳐 넘긴다. 첫 줄과 스택이 그대로 남는다
        assert.strictEqual(failed?.message, "효과가 실패했다");
        assert.instanceOf(failed?.error, Error);
        assert.include((failed?.error as Error).message, "connect ECONNREFUSED");
        assert.include((failed?.error as Error).stack, "errorReporting.test.ts");
    });

    it("logWarning 아래는 보고하지 않는다", () =>
    {
        Effect.runSync(Effect.logWarning("빠진 설정이 있다"));
        Effect.runSync(Effect.logInfo("한 회차를 돌았다"));

        assert.deepEqual(take(), []);
    });

    it("첫 문장만 이슈를 묶는 기준으로 쓰고 뒤의 문장은 곁들인 자료로 싣는다", () =>
    {
        Effect.runSync(Effect.logError("청구월 마감 실패", "contract-7f3a"));

        const [report] = take();

        assert.strictEqual(report?.message, "청구월 마감 실패");
        assert.deepEqual(report?.extra, ["contract-7f3a"]);
    });

    it("Effect 의 줄이 아닌 콘솔 출력은 보고하지 않는다", () =>
    {
        console.log("[next] ERROR (#1) 처럼 보이는 남의 줄");
        console.error(new Error("Next 가 찍는 오류"));

        assert.deepEqual(take(), []);
    });

    it("이미 설치되었으면 다시 붙지 않아 한 번만 보고한다", () =>
    {
        installErrorReporting((report) => received.push(report));
        installErrorReporting((report) => received.push(report));

        Effect.runSync(Effect.logFatal("런타임이 서지 못했다"));

        const reports = take();

        assert.lengthOf(reports, 1);
        assert.strictEqual(reports[0]?.level, "fatal");
    });
});
