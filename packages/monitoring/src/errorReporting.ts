/**
 * `Effect.logError` 로 남긴 줄을 오류 보고로 잇는 다리.
 *
 * 이 저장소의 실패는 대개 던지지 않는다. cron 의 문과 발송기는 실패를 `Effect.logError` 로 남기고 500 으로 답하고, 서버
 * 액션은 실패를 결과로 돌려준다. 그래서 오류 추적을 깔기만 하면 Next 가 받는 「던져진 오류」만 잡혀서 실패 대부분이 여전히
 * 함수 로그에만 남는다. 이 다리가 그 줄을 PostHog 오류 추적으로 올린다.
 *
 * ⚠ **Effect 가 아니라 콘솔에 붙는다.** 처음에는 Effect 의 기본 로거 묶음에 로거를 하나 더했는데, 배포 빌드에서는
 *    `instrumentation.ts` 와 라우트들이 서로 다른 번들이라 Effect 도 둘이 읽혀서, `register` 에서 더한 로거를 라우트의
 *    Effect 가 보지 못했다(로컬 프로덕션 빌드에서 확인). 콘솔은 프로세스에 하나라서 어느 번들의 Effect 가
 *    남긴 줄이든 여기를 지난다.
 * ⚠ **Effect 의 기본 로거가 찍는 머리를 읽는다.** 기본 로거는 `[시각] ERROR (#파이버):` 로 시작하는 문자열 하나와 로그에
 *    넘긴 값들을 그대로 `console.log` 에 넘긴다. 그 모양이 바뀌면 이 다리가 아무것도 올리지 않으므로, 테스트가 실제
 *    `Effect.logError` 를 돌려 그 모양을 잰다.
 * ⚠ **오류와 치명만 올린다.** 경고는 「빠진 설정」처럼 예상한 상태를 알리는 줄이라 올리면 이슈가 쌓여 진짜 실패가 묻힌다.
 * ⚠ **한 프로세스에 한 번만 붙인다.** 두 번 붙으면 같은 실패가 이슈 둘이 된다.
 */

export interface ErrorReport
{
    readonly level: "error" | "fatal";
    /**
     * 로그의 첫 문장. 같은 실패를 한 이슈로 묶는 기준이 된다. 뒤의 문장은 계약 번호처럼 값인 일이 많아서, 그것까지 넣으면
     * 계약마다 이슈가 갈라진다. 그래서 뒤의 문장은 `extra` 로 보낸다
     */
    readonly message: string;
    /** 원인. 로그에 넘긴 오류이거나, 실패한 효과의 원인을 Effect 가 펼쳐 적은 글이다 */
    readonly error: unknown;
    /** 문장도 원인도 아닌 나머지 값. 빠진 설정의 이름처럼 로그에 함께 적힌 자료다 */
    readonly extra: ReadonlyArray<unknown>;
}

/** `[01:58:59.826] ERROR (#10):` 의 앞쪽. 파이버 번호 뒤에는 로그 구간(span)이 붙을 수 있다 */
const HEADER = /^\[\d{2}:\d{2}:\d{2}\.\d{3}\] (ERROR|FATAL) \(#\d+\)/;

/**
 * Effect 가 실패의 원인을 펼쳐 적은 글. 첫 줄이 오류의 종류와 문장이고 그 아래가 스택이다. 스택이 빈 원인도 있어서
 * `at` 줄을 찾지 않고 여러 줄인지만 본다. 로그에 넘기는 문장은 한 줄이다
 */
const isPrettyCause = (value: string): boolean => value.includes("\n");

const errorFromPretty = (pretty: string): Error =>
{
    const error = new Error(pretty.split("\n")[0] ?? pretty);

    error.stack = pretty;

    return error;
};

/**
 * 콘솔에 넘어온 값들이 Effect 의 오류 줄이면 보고로 바꾼다. 아니면 `null` 이다.
 */
export const reportFromConsole = (args: ReadonlyArray<unknown>): ErrorReport | null =>
{
    const [header, ...rest] = args;
    const matched = typeof header === "string" ? HEADER.exec(header) : null;

    if (matched === null)
    {
        return null;
    }

    let message: string | undefined = undefined;
    const extra: Array<unknown> = [];
    let error: unknown = undefined;

    for (const each of rest)
    {
        if (each instanceof Error)
        {
            error ??= each;
        }
        else if (typeof each === "string" && isPrettyCause(each))
        {
            error ??= errorFromPretty(each);
        }
        else if (typeof each === "string" && message === undefined)
        {
            message = each;
        }
        else
        {
            extra.push(each);
        }
    }

    return { level: matched[1] === "FATAL" ? "fatal" : "error", message: message ?? "", error, extra };
};

const INSTALLED = Symbol.for("@os-playground/monitoring/errorReporting");

type ConsoleMethod = (...args: Array<unknown>) => void;

/** 콘솔에 다리를 한 번 붙인다. 두 번째부터는 아무것도 하지 않는다 */
export const installErrorReporting = (report: (report: ErrorReport) => void): void =>
{
    if (Reflect.get(globalThis, INSTALLED) === true)
    {
        return;
    }

    Reflect.set(globalThis, INSTALLED, true);

    // Effect 는 평소 `console.log` 로 찍고, 표준 오류로 보내라는 설정이 켜지면 `console.error` 로 찍는다
    for (const method of ["log", "error"] as const)
    {
        const original: ConsoleMethod = console[method].bind(console);

        console[method] = (...args: Array<unknown>): void =>
        {
            original(...args);

            try
            {
                const found = reportFromConsole(args);

                if (found !== null)
                {
                    report(found);
                }
            }
            catch
            {
                // 보고가 깨져도 로그를 남긴 쪽의 일은 계속된다. 같은 줄이 이미 함수 로그에 적혔다
            }
        };
    }
};
