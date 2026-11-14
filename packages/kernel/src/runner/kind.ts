/**
 * 실행기 어댑터의 종류만 정한다. 다른 파일을 호출하지 않아 `../workspace.ts` 도 읽을 수 있다(`select.ts` 는 `bundle.ts` 를 거쳐 그 파일을 호출한다).
 */
export type RunnerKind = "process" | "inline" | "sandbox";

/**
 * 이 서버가 쓸 실행기 어댑터의 종류(`KERNEL_RUNNER`).
 *
 * | `KERNEL_RUNNER` | 어댑터 |
 * |---|---|
 * | `sandbox` | 자리마다의 Vercel Sandbox(C-6). 자리마다 기계를 나눈다 |
 * | `inline` | 같은 프로세스. 테스트와, 샌드박스를 쓸 수 없을 때의 비상구 |
 * | `process` | 턴마다 자식 프로세스 |
 * | 없음 | Vercel 이면 `sandbox`, 그 밖(로컬 개발)이면 `process` |
 *
 * ⚠ Vercel 의 기본이 `inline` 에서 `sandbox` 로 바뀌었다(C-6). 함수 안에서 에이전트의 셸이 실행되면 자리 사이를 막지 못한다.
 */
export const runnerKind = (env: NodeJS.ProcessEnv = process.env): RunnerKind =>
{
    switch (env.KERNEL_RUNNER)
    {
        case "sandbox":
        case "inline":
        case "process":
            return env.KERNEL_RUNNER;
        default:
            return env.VERCEL === undefined ? "process" : "sandbox";
    }
};
