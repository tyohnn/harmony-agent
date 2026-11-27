/**
 * 인터프리터 안에서 `import ... from "@harmony/workflow"` 이 받는 모듈의 글.
 * 에이전트가 쓰는 SDK 의 값(defineWorkflow · schedule · webhook · appEvent)이다.
 */
export const SDK_MODULE_SOURCE = `
export const defineWorkflow = (definition) => definition;
export const schedule = (cron, timeZone) => ({ kind: "schedule", cron, timeZone });
export const webhook = () => ({ kind: "webhook" });
export const appEvent = (app, event) => ({ kind: "app_event", app, event });
`;

/**
 * 모듈보다 먼저 도는 글. 시계 · 난수 · eval · GC 에 기대는 전역과 함수 생성자를 걷고, ctx 를 지어 돌려준다.
 * ⚠ 이 글은 배포 검사의 둘째 겹이다. 검사를 빠져나간 코드도 시계와 난수와 새 코드 짓기에 닿지 못한다.
 * ⚠ **쓰는 내장(JSON · Promise · Error · Object)은 모듈이 돌기 전에 이 클로저에 잡아 둔다.** 코드가 나중에 `JSON.parse` 를 바꿔도
 *    커널의 답(replay · new · stop)을 다르게 읽게 만들지 못한다.
 * ⚠ 노드는 `__workflow_node` 하나로 커널에 간다. 루프(`each`)와 갈래(`parallel`)는 노드를 묶는 함수라 커널에 가지 않는다.
 */
export const PRELUDE_SOURCE = `
(() =>
{
    "use strict";
    const send = globalThis.__workflow_node;
    const parse = JSON.parse;
    const stringify = JSON.stringify;
    const P = Promise;
    const resolved = (value) => P.resolve(value);
    const rejected = (error) => P.reject(error);
    const pending = () => new P(() => {});
    const E = Error;
    const freeze = Object.freeze;
    const defineProperty = Object.defineProperty;
    const getPrototypeOf = Object.getPrototypeOf;
    const Px = Proxy;
    const isArray = Array.isArray;
    const floor = Math.floor;
    const min = Math.min;
    const max = Math.max;

    delete globalThis.__workflow_node;
    delete globalThis.Date;
    delete globalThis.eval;
    delete globalThis.Function;
    delete globalThis.WeakRef;
    delete globalThis.FinalizationRegistry;
    Math.random = () => { throw new E("Math.random 은 쓸 수 없어요"); };
    for (const fn of [function () {}, async function () {}, function* () {}, async function* () {}])
    {
        defineProperty(getPrototypeOf(fn), "constructor", { value: undefined, writable: false, configurable: false });
    }

    const call = (payload) =>
    {
        const answer = parse(send(stringify(payload === undefined ? null : payload)));
        if (answer.kind === "replay")
        {
            if (answer.outcome.ok)
            {
                return resolved(answer.outcome.value);
            }
            const error = new E(answer.outcome.error.message);
            error.code = answer.outcome.error.code;
            return rejected(error);
        }
        return pending();
    };

    const app = (name) => new Px({}, { get: (_, tool) => typeof tool === "string" ? (input) => call({ kind: "tool", app: name, tool, input }) : undefined });
    const tools = new Px({}, { get: (_, name) => typeof name === "string" ? app(name) : undefined });

    // ⚠ 동시에 도는 갈래 수는 100개(커널의 한 번 돌리기 상한)까지다. 기본은 하나씩 차례로다(n8n 의 루프와 같다)
    const each = async (items, fn, options) =>
    {
        if (!isArray(items) || typeof fn !== "function")
        {
            throw new E("ctx.each 는 (목록, 함수, { concurrency }) 를 받아요");
        }
        const wanted = options && typeof options.concurrency === "number" ? floor(options.concurrency) : 1;
        const width = min(max(wanted, 1), 100, items.length);
        const results = [];
        let next = 0;
        const worker = async () =>
        {
            while (next < items.length)
            {
                const index = next;
                next += 1;
                results[index] = await fn(items[index], index);
            }
        };
        const workers = [];
        for (let i = 0; i < width; i += 1)
        {
            workers.push(worker());
        }
        await P.all(workers);
        return results;
    };

    const parallel = (branches) =>
    {
        if (!isArray(branches))
        {
            throw new E("ctx.parallel 은 함수나 약속의 목록을 받아요");
        }
        return P.all(branches.map((branch) => typeof branch === "function" ? branch() : branch));
    };

    return (input) => freeze({
        input,
        tools,
        agent: (agent, input) => call({ kind: "agent", agent, input }),
        http: (request) => call({ kind: "http", url: request && request.url, method: request && request.method, headers: request && request.headers, body: request && request.body }),
        approve: (request) => call({ kind: "approve", title: request && request.title, detail: request && request.detail }),
        sleep: (duration) => call({ kind: "sleep", duration }),
        sleepUntil: (at) => call({ kind: "sleep_until", at }),
        waitFor: (signal, options) => call({ kind: "wait", signal, timeout: options && options.timeout, external: options && options.external }),
        each,
        parallel,
    });
})()
`;
