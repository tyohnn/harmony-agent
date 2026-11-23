#!/usr/bin/env node
/**
 * 녹화(테이프)를 뜬다(2026-11-09, `docs/decisions/2026-11-09-녹화는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-실행한다.md`).
 *
 *   npm run record -- <시나리오 이름> [--budget <달러>]   창을 실물 모드로 띄워 시나리오를 실행하고, 끝나면 recordings/<이름>/tape.jsonl 을 갈아 끼운다
 *   npm run record -- --check                            시나리오가 바뀌었거나 테이프가 없는 이름을 알린다(pr:check 의 「녹화」 칸)
 *
 * ⚠ **모델을 호출한다.** 키(CLAUDE_API_KEY · ANTHROPIC_API_KEY · AI_GATEWAY_API_KEY)가 있어야 하고 돈이 든다. 턴이 끝날 때마다 누계를
 *   `--budget`(기본 $1)과 견주어, 넘으면 남은 턴을 보내지 않고 옛 테이프를 둔다. 테스트와 pr:check 는 이 명령으로 뜨지 않는다.
 * ⚠ 창을 `RECORD_PORT`(기본 3870)에 개발 서버로 띄운다. 같은 폴더의 개발 서버(`npm run dev`)가 떠 있으면 내리고 실행한다.
 * ⚠ 시나리오가 본보기 앱(`apps`)을 청하면 그 서버를 `RECORD_APP_PORT`(기본 3871)에 함께 띄우고 그 주소로 다시 설치한다.
 *   댓글 단계(`comment`)는 그 세션의 마지막 앱 화면에 댓글 창구로 단다(2026-11-09, 2b).
 * ⚠ 프로젝트 채널 시나리오(`setup.kind: "project-channel"`, 2026-11-20 에 팀 채널을 갈음)는 `record/channel.mjs` 가 뜬다. 비용은 세지 않는다.
 * ⚠ 시나리오의 모양과 지문은 도메인이 정한다. 커널과 도메인은 TypeScript 라서 jiti 로 읽는다.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { createJiti } from "jiti";

import { unansweredAsks } from "./record/approvals.mjs";
import { recordProjectChannel } from "./record/channel.mjs";
import { checkModelKey } from "./record/key-check.mjs";
import { mediaTypeOf, overBudget, parseRecordArgs, replaceTape, staleTapes } from "./record/tape-file.mjs";

const root = join(import.meta.dirname, "..");
const recordings = join(root, "recordings");
const jiti = createJiti(import.meta.url);
const { decodeScenario, MODELS, scenarioHash } = await jiti.import("@os-playground/session");

const hashOf = (text) =>
{
    const scenario = decodeScenario(text);

    return scenario === undefined ? undefined : scenarioHash(scenario);
};

const options = parseRecordArgs(process.argv.slice(2));

if (options.check)
{
    const stale = staleTapes(recordings, hashOf);

    if (stale.length === 0)
    {
        console.log("테이프가 모두 시나리오와 맞아요.");
        process.exit(0);
    }

    for (const entry of stale)
    {
        console.log(`- ${entry.name}: ${entry.reason}`);
    }

    console.log(`다시 뜰 테이프 ${stale.length}개. npm run record -- <이름> 으로 뜹니다.`);
    process.exit(1);
}

const dir = join(recordings, options.name);
const scenarioPath = join(dir, "scenario.json");
const scenario = existsSync(scenarioPath) ? decodeScenario(readFileSync(scenarioPath, "utf8")) : undefined;

if (scenario === undefined)
{
    console.error(`${scenarioPath} 를 읽지 못했어요. 시나리오의 모양은 packages/session/src/tape.ts 의 Scenario 입니다.`);
    process.exit(2);
}

const model = MODELS.find((choice) => choice.key === scenario.model);

if (model === undefined)
{
    console.error(`모르는 모델이에요: ${scenario.model}. packages/session/src/models.ts 의 키를 씁니다(예: haiku-5.5).`);
    process.exit(2);
}

// ⚠ 창을 띄우기 전에 키를 확인한다(`record/key-check.mjs`). 거절된 키로 뜨면 클로드 코드가 몇 분 되풀이한 뒤 「Not logged in」으로만 끝난다
const keyCheck = await checkModelKey(process.env, model);

if (!keyCheck.ok)
{
    console.error(`뜨지 못했어요: ${keyCheck.reason} 옛 테이프는 그대로예요.`);
    process.exit(1);
}

console.log(`${keyCheck.name} 로 뜹니다(${keyCheck.route === "gateway" ? "Vercel AI Gateway" : "Anthropic"}).`);

const port = Number(process.env.RECORD_PORT ?? "3870");
const base = `http://127.0.0.1:${port}`;
const callsFile = join(dir, "tape.calls.tmp");

rmSync(callsFile, { force: true });

const appPort = Number(process.env.RECORD_APP_PORT ?? "3871");
const appBase = `http://127.0.0.1:${appPort}`;
const log = [];

const launch = (command, args, cwd, env) =>
{
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });

    child.stdout.on("data", (chunk) => log.push(String(chunk)));
    child.stderr.on("data", (chunk) => log.push(String(chunk)));

    return child;
};

const children = [
    launch("npx", ["next", "dev", "-p", String(port)], join(root, "apps", "shell"), { KERNEL_MODE: "real", KERNEL_MODEL_TAPE: `record:${callsFile}`, KERNEL_RECORD: "off", KERNEL_SCHEDULER: "off", OS_PUBLIC_URL: base, PORT: String(port) }),
    ...((scenario.apps ?? []).includes("sample-todo") ? [launch("node", [join(root, "examples", "sample-app", "server.mjs")], root, { SAMPLE_APP_PORT: String(appPort), OS_PUBLIC_URL: base })] : []),
];

const stop = () =>
{
    for (const child of children)
    {
        try
        {
            process.kill(-child.pid, "SIGTERM");
        }
        catch
        {
            // 이미 내려갔다
        }
    }
};

/** 본보기 앱의 매니페스트. e2e(`widgets.spec.ts`)와 같은 모양이고 주소만 이 뜨기의 것이다 */
const SAMPLE_TODO = {
    id: "sample-todo",
    name: "할 일 카드",
    server: { url: `${appBase}/mcp` },
    webhook: { url: `${appBase}/webhooks`, events: ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] },
    permissions: ["conversation.read"],
};

// ⚠ 도중에 끊겨도(Ctrl+C · 시간 초과) 띄운 창을 내린다. 남으면 다음 뜨기가 같은 포트를 쓰지 못한다
for (const signal of ["SIGINT", "SIGTERM"])
{
    process.on(signal, () =>
    {
        stop();
        process.exit(130);
    });
}

let cookie = "";

const call = async (path, init = {}) =>
{
    const response = await fetch(`${base}${path}`, { ...init, headers: { "content-type": "application/json", cookie, ...(init.headers ?? {}) } });
    const set = response.headers.getSetCookie?.() ?? [];

    if (set.length > 0)
    {
        cookie = [...cookie.split("; ").filter(Boolean), ...set.map((line) => line.split(";")[0])].join("; ");
    }

    const text = await response.text();

    try
    {
        return { status: response.status, body: JSON.parse(text) };
    }
    catch
    {
        return { status: response.status, body: text };
    }
};

const ready = async () =>
{
    for (let attempt = 0; attempt < 120; attempt += 1)
    {
        try
        {
            if ((await fetch(`${base}/api/auth`)).status < 500)
            {
                return true;
            }
        }
        catch
        {
            // 아직 뜨지 않았다
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    return false;
};

/** 시나리오가 세우는 받는 이. 새로 고용한 에이전트와의 DM 이면 시나리오의 모델로 빈 에이전트를 세운다. 시나리오의 스킬(`setup.skills`)이 있으면 그 앱을 정의의 앱 칸에 적는다 */
const recipient = async () =>
{
    if (scenario.setup.kind === "harmony")
    {
        const instances = await call("/api/instances");

        return instances.body.find((instance) => instance.harmony === true)?.id;
    }

    const name = scenario.setup.name ?? `녹화 ${options.name} ${Date.now()}`;
    // ⚠ 에이전트 정의는 스킬을 따로 적지 않는다(2026-11-18). 시나리오의 스킬(`<앱 번호>:<스킬 이름>`)이 있으면 그 앱과 시나리오가 추가하는 앱을 정의의 앱 칸에 적는다.
    //   앱 칸을 적으면 적은 앱만 실리므로 시나리오의 앱도 함께 적는다
    const skillApps = (scenario.setup.skills ?? []).map((skillId) => skillId.split(":")[0] ?? "").filter((appId) => appId !== "");
    const apps = skillApps.length === 0 ? [] : [...new Set([...(scenario.apps ?? []), ...skillApps])];
    const agent = await call("/api/agents", { method: "POST", body: JSON.stringify({ name, model: { id: model.id }, ...(scenario.setup.system === undefined ? {} : { system: scenario.setup.system }), tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true } }], ...(apps.length === 0 ? {} : { apps }), hooks: [] }) });
    const deployment = await call(`/api/agents/${agent.body.id}/instances`, { method: "POST", body: JSON.stringify({ name }) });

    return deployment.body.id;
};

/** 그 세션에서 아직 답하지 않은 승인의 질문 번호(`record/approvals.mjs`). 프로젝트 채널을 뜰 때 승인을 기다리는 세션에 답한다 */
const pendingAsks = (sessionId) => unansweredAsks(`${base}/api/sessions/${sessionId}/events`, cookie);

/** 지금까지 본 앱 화면(도구 호출 번호). 댓글 단계가 마지막 화면에 단다 */
const widgets = [];

/**
 * 턴이 끝난 뒤에도 이벤트가 이만큼 조용해야 끝난 것으로 본다. 하위 에이전트 · 백그라운드 작업이 남으면 SDK 는 결과를 낸 뒤에도 흐름을 닫지 않고,
 * 작업이 끝났다는 알림에 다시 깨어 둘째 결과를 낸다(`docs/findings.md`). 첫 결과에서 멈추면 그 뒤의 모델 호출이 테이프에 남지 않는다
 */
const QUIET_MS = 15_000;

/** 한 턴이 끝날 때까지 이벤트를 읽는다. 승인은 시나리오의 답으로 넘기고, 비용이 상한을 넘으면 멈춘다 */
const untilFinished = async (sessionId, from, interrupting = false) =>
{
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000);
    const response = await fetch(`${base}/api/sessions/${sessionId}/events`, { headers: { cookie, "last-event-id": String(from - 1) }, signal: controller.signal });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let index = from;
    let finished;
    let lastEventAt = Date.now();

    try
    {
        while (true)
        {
            const read = reader.read();
            let quietTimer;
            const step = finished === undefined
                ? await read
                : await Promise.race([read, new Promise((resolve) =>
                {
                    quietTimer = setTimeout(() => resolve({ quiet: true }), Math.max(0, lastEventAt + QUIET_MS - Date.now()));
                })]);

            clearTimeout(quietTimer);

            if (step.quiet === true)
            {
                return { ...finished, index };
            }

            const { value, done } = step;

            if (done)
            {
                return finished === undefined ? { ok: false, reason: "이벤트의 흐름이 끊겼어요", index } : { ...finished, index };
            }

            buffer += decoder.decode(value, { stream: true });

            for (let at = buffer.indexOf("\n\n"); at >= 0; at = buffer.indexOf("\n\n"))
            {
                const chunk = buffer.slice(0, at);

                buffer = buffer.slice(at + 2);

                const data = chunk.split("\n").find((line) => line.startsWith("data: "));

                if (data === undefined)
                {
                    continue;
                }

                index += 1;
                lastEventAt = Date.now();

                const event = JSON.parse(data.slice(6)).event;

                if (event.kind === "app.widget")
                {
                    widgets.push(event.toolUseId);
                }

                if (event.kind === "permission.asked")
                {
                    await call(`/api/sessions/${sessionId}/permissions`, { method: "POST", body: JSON.stringify({ requestId: event.requestId, decision: scenario.approvals ?? "allow" }) });
                }

                // ⚠ 객관식 질문에는 질문마다 첫 보기로 답한다. 재생하는 e2e 도 첫 보기를 선택해야 테이프의 다음 호출과 짝지어진다
                if (event.kind === "question.asked")
                {
                    const answers = Object.fromEntries(event.questions.flatMap((question) => (question.options.length === 0 ? [] : [[question.question, question.options[0].label]])));

                    await call(`/api/sessions/${sessionId}/questions`, { method: "POST", body: JSON.stringify({ requestId: event.requestId, answers }) });
                }

                if (event.kind === "session.failed")
                {
                    return { ok: false, reason: event.message, index };
                }

                if (event.kind === "session.finished")
                {
                    if (overBudget(event.costUsd, options.budget))
                    {
                        return { ok: false, reason: `비용 상한($${options.budget})을 넘었어요: $${event.costUsd.toFixed(4)}`, index };
                    }

                    // ⚠ 시나리오가 멈춘 턴은 오류 결과(`error_during_execution`)로 끝난다. 그 결과만 실패로 세지 않는다
                    if (event.isError && !(interrupting && event.subtype === "error_during_execution"))
                    {
                        return { ok: false, reason: event.result ?? event.subtype, index };
                    }

                    // ⚠ 둘째 결과가 오면 비용(세션의 누계)을 그것으로 바꾼다
                    finished = { ok: true, costUsd: event.costUsd };
                }
            }
        }
    }
    finally
    {
        clearTimeout(timer);
        controller.abort();
    }
};

/** 적힌 호출로 테이프의 머리를 짓는다 */
const finish = (costUsd, sessionId) =>
{
    const callsText = existsSync(callsFile) ? readFileSync(callsFile, "utf8") : "";

    if (callsText.trim() === "")
    {
        return { ok: false, reason: "모델 호출이 하나도 적히지 않았어요. 대리 창구가 꺼져 있는지(KERNEL_TURN_PROXY) 봅니다" };
    }

    const header = { kind: "tape", version: 1, scenario: options.name, scenarioHash: scenarioHash(scenario), model: model.id, recordedAt: new Date().toISOString(), costUsd };

    return { ok: true, header, callsText, sessionId };
};

const record = async () =>
{
    if (!(await ready()))
    {
        return { ok: false, reason: `창이 ${base} 에 뜨지 않았어요` };
    }

    const login = await call("/api/auth/login", { method: "POST", body: JSON.stringify({ email: "me@playground.local", password: "playground" }) });

    if (login.status !== 200)
    {
        return { ok: false, reason: `시드 계정으로 들어가지 못했어요(${login.status})` };
    }

    // ⚠ 새 조직에서 뜨면 그 조직으로 옮긴다(조직 쿠키). 프로젝트 · 공간의 이름이 그 조직에서 하나뿐이라 테이프의 이름표가 재생에서도 맞는다
    if (scenario.org === "fresh")
    {
        const org = await call("/api/orgs", { method: "POST", body: JSON.stringify({ name: `녹화 ${randomUUID().slice(0, 8)}` }) });

        if (org.status >= 400)
        {
            return { ok: false, reason: `새 조직을 세우지 못했어요(${org.status})` };
        }
    }

    for (const app of scenario.apps ?? [])
    {
        const manifest = app === "sample-todo" ? SAMPLE_TODO : undefined;

        await call(`/api/apps/${app}`, { method: "DELETE" });

        const installed = await call("/api/apps", { method: "POST", body: JSON.stringify(manifest) });

        if (installed.status >= 400)
        {
            return { ok: false, reason: `앱 ${app} 을 설치하지 못했어요(${installed.status})` };
        }
    }

    // ⚠ 프로젝트 채널은 받는 이 하나가 아니라 프로젝트를 열고 채널에 말을 남긴다(`record/channel.mjs`)
    if (scenario.setup.kind === "project-channel")
    {
        const channel = await recordProjectChannel({ call, scenario, modelId: model.id, turnOptions: { model: scenario.model, mode: scenario.mode ?? "default", ...(scenario.effort === undefined ? {} : { effort: scenario.effort }) }, pendingAsks });

        return channel.ok ? finish(channel.costUsd) : channel;
    }

    const instanceId = await recipient();

    if (instanceId === undefined)
    {
        return { ok: false, reason: "받는 이를 세우지 못했어요" };
    }

    // ⚠ 붙이기(`/api/attachments`)는 걷었다(2026-11-11 · 2026-11-18). 고용한 에이전트의 세션은 실행 주체(뜨는 나)가 추가한 앱을 모두 싣는다
    // ⚠ 권한 방식이 없으면 묻는 쪽으로 뜬다. 재생(커널의 `scenarioOptions`)과 같아야 테이프와 짝지어진다
    const turnOptions = { model: scenario.model, mode: scenario.mode ?? "default", ...(scenario.effort === undefined ? {} : { effort: scenario.effort }) };
    let sessionId;
    let index = 0;
    let costUsd = 0;

    for (const [at, message] of scenario.messages.entries())
    {
        const uploads = message.upload === undefined ? [] : [{ name: message.upload, mediaType: mediaTypeOf(message.upload), data: readFileSync(join(dir, message.upload)).toString("base64") }];
        const body = { text: message.text, options: turnOptions, ...(uploads.length === 0 ? {} : { uploads }) };

        // ⚠ 새 DM 에서 보내는 말이면 앞 DM 을 보관한다. 그 고용한 에이전트에게 다시 보내면 보관하지 않은 DM 이 없어 새 DM 이 선다(`sendToDm`)
        if (message.newSession === true && sessionId !== undefined)
        {
            const archived = await call(`/api/sessions/${sessionId}`, { method: "PATCH", body: JSON.stringify({ archived: true }) });

            if (archived.status >= 400)
            {
                return { ok: false, reason: `앞 DM 을 보관하지 못했어요(${archived.status})` };
            }

            sessionId = undefined;
            index = 0;
        }

        const sent = sessionId === undefined
            ? await call("/api/sessions", { method: "POST", body: JSON.stringify({ ...body, instanceId }) })
            : message.comment === undefined
                ? await call(`/api/sessions/${sessionId}/messages`, { method: "POST", body: JSON.stringify(body) })
                : await call(`/api/sessions/${sessionId}/comments`, { method: "POST", body: JSON.stringify({ toolUseId: widgets.at(-1), anchor: { kind: "element", ...message.comment }, body: message.text }) });

        sessionId = sessionId ?? sent.body?.id;

        if (sessionId === undefined || sent.status >= 400)
        {
            const detail = typeof sent.body === "object" && sent.body !== null && typeof sent.body.error === "string" ? `: ${sent.body.error}` : "";

            return { ok: false, reason: `말을 보내지 못했어요(${sent.status}${detail}, 지금까지 본 앱 화면 ${widgets.length}개)` };
        }

        let stopped;
        const stopper = message.interruptAfterMs === undefined
            ? undefined
            : setTimeout(() =>
            {
                stopped = call(`/api/sessions/${sessionId}/interrupt`, { method: "POST" });
            }, message.interruptAfterMs);
        const turn = await untilFinished(sessionId, index, stopper !== undefined);

        clearTimeout(stopper);

        const stop = stopped === undefined ? undefined : await stopped;

        // ⚠ 멈추라고 한 턴인데 멈추지 못했으면(이미 끝났거나 창구가 거절했으면) 뜬 장면이 시나리오와 달라 테이프를 갈지 않는다
        if (stopper !== undefined && (stop === undefined || stop.status !== 204))
        {
            return { ok: false, reason: `「멈추기」를 누르지 못했어요(${stop?.status ?? "그 전에 턴이 끝남"}). interruptAfterMs 를 줄여 봅니다` };
        }

        index = turn.index;

        if (!turn.ok)
        {
            return turn;
        }

        // ⚠ 이어 간 턴의 비용은 세션 전체의 누계다(`docs/findings.md`)
        costUsd = turn.costUsd;
        console.log(`턴 ${at + 1}/${scenario.messages.length} 끝 · 누계 $${costUsd.toFixed(4)}`);
    }

    return finish(costUsd, sessionId);
};

const started = Date.now();
const result = await record().catch((error) => ({ ok: false, reason: error instanceof Error ? error.message : String(error) }));

stop();
replaceTape(dir, result);
rmSync(callsFile, { force: true });

if (!result.ok)
{
    console.error(`뜨지 못했어요: ${result.reason}. 옛 테이프는 그대로예요.`);
    console.error(log.join("").split("\n").filter((line) => /error|오류|못했/i.test(line)).slice(-10).join("\n"));
    process.exit(1);
}

console.log(`${join("recordings", options.name, "tape.jsonl")} 를 갈아 끼웠어요 · 호출 ${result.callsText.trim().split("\n").length}개 · $${result.header.costUsd.toFixed(4)} · ${Math.round((Date.now() - started) / 1000)}초`);
