import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { decodeScenario, decodeTape, drifted, idLabels, labelIds, mergeDeltas, neutralize, pickCall, placeOf, promptKey, requestKeys, requestShape, restore, sessionOfPrompt, sessionOpeners, unlabelIds, type Scenario, type TapeCall, type TapeSession, type TurnOptions } from "@os-playground/session";

import type { FetchLike } from "./egress";
import { recordingsDir } from "./recordings";

/**
 * 모델 테이프(2026-11-09, `docs/decisions/2026-11-09-녹화는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-실행한다.md`).
 * 대리 창구의 모델 길(`turn-proxy.ts` 의 `answerProxy`)에 끼운다. 재생하는 세션은 모델 대신 테이프가 답하고, 녹화하는 동안은 모델의 답을 테이프에 적는다.
 * 짝짓기 · 경로 바꾸기 · 조각 합치기의 규칙은 도메인(`@os-playground/session` 의 `tape.ts`)에 있다.
 *
 * ⚠ **재생은 세션마다 따로 짝짓는다.** 테이프는 세션의 첫 메시지로 선택하고(`tapeForPrompt`), 턴을 열 때 그 세션에 묶는다(`bindTape`). 바인딩은 이 서버의
 *    메모리에 있다. 재생은 e2e 와 로컬에서만 실행되어 서버가 하나이고, 서버를 다시 실행하면 쓴 줄을 잊고 마지막 메시지로만 짝짓는다.
 * ⚠ **답에 박힌 DB 번호는 이름표로 적는다**(2026-11-10). 모델은 도구 결과에서 읽은 팀 · 공간의 번호를 도구 입력에 담는데, 재생하는 DB 의 번호는 다르다.
 *    녹화할 때 그 요청의 이름표(`idLabels`)로 바꿔 적고, 재생할 때 지금 요청의 같은 이름표의 번호로 되돌린다.
 * ⚠ **재생하는 세션의 모델 호출은 위로 보내지 않는다.** 테이프에 답이 없으면 400 으로 답해 클로드 코드가 다시 보내지 않고 그 턴만 멈춘다.
 * ⚠ 녹화는 `KERNEL_MODEL_TAPE=record:<파일>` 이고 실물 모드이며 Vercel 밖일 때 이 서버를 지나는 모든 모델 호출을 그 파일에 적는다. `npm run record` 가 한 시나리오만 실행할 때 켠다.
 */
export const SCENARIO_FILE = "scenario.json";

export const TAPE_FILE = "tape.jsonl";

/** 시나리오 하나와 그 테이프(있으면) */
export interface ScenarioEntry
{
    readonly name: string;
    readonly scenario: Scenario;
    readonly tape?: { readonly scenarioHash: string; readonly calls: ReadonlyArray<TapeCall>; readonly sessions: ReadonlyArray<TapeSession> };
}

/** `recordings/` 아래 시나리오 폴더 모두. 시나리오 파일을 읽지 못한 폴더는 건너뛴다 */
export const listScenarios = (root: string): ReadonlyArray<ScenarioEntry> =>
{
    const dir = recordingsDir(root);

    if (!existsSync(dir))
    {
        return [];
    }

    return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((entry): Array<ScenarioEntry> =>
    {
        const scenarioPath = join(dir, entry.name, SCENARIO_FILE);
        const scenario = existsSync(scenarioPath) ? decodeScenario(readFileSync(scenarioPath, "utf8")) : undefined;

        if (scenario === undefined)
        {
            return [];
        }

        const tapePath = join(dir, entry.name, TAPE_FILE);
        const tape = existsSync(tapePath) ? decodeTape(readFileSync(tapePath, "utf8")) : undefined;

        return [{ name: entry.name, scenario, ...(tape === undefined ? {} : { tape: { scenarioHash: tape.header.scenarioHash, calls: tape.calls, sessions: tape.sessions } }) }];
    });
};

/**
 * 세션의 첫 메시지로 선택한 테이프의 시나리오 이름. 첫 메시지가 시나리오의 세션을 여는 메시지(`sessionOpeners`)이거나, 테이프에 적힌 세션의 첫 메시지(에이전트가 연 세션,
 * `sessionOfPrompt`)이면 그 시나리오다. 테이프가 있는 시나리오만 선택한다
 */
export const tapeForPrompt = (prompt: string, root: string): string | undefined =>
    listScenarios(root).find((entry) => entry.tape !== undefined
        && (sessionOpeners(entry.scenario).some((opener) => opener.trim() === prompt.trim()) || sessionOfPrompt(entry.tape.sessions, prompt) !== undefined))?.name;

interface Binding
{
    readonly scenario: Scenario;
    readonly calls: ReadonlyArray<TapeCall>;
    readonly used: Set<number>;
    place?: string;
    drift: number;
}

// ⚠ `globalThis` 에 둔다. 묶는 쪽(`turns.ts`)과 읽는 쪽(대리 창구의 라우트)이 다른 번들이어도, `next dev` 가 모듈을 다시 읽어도 같은 바인딩을 본다
/** 이 서버의 메모리에 둘 테이프의 바인딩 · 녹화 위치 · 세션 번호 · 첫 메시지를 적은 세션 */
interface TapeHolder
{
    osPlaygroundTapeBindings?: Map<string, Binding>;
    osPlaygroundTapePlaces?: Map<string, string>;
    osPlaygroundTapeSessions?: Map<string, Map<string, number>>;
    osPlaygroundTapeNoted?: Map<string, Set<string>>;
}

const holder = globalThis as typeof globalThis & TapeHolder;
const bindings: Map<string, Binding> = (holder.osPlaygroundTapeBindings ??= new Map());

/**
 * 테이프로 실행되는 턴의 모델 · 노력 · 권한 방식. 시나리오를 녹화한 그대로 실행된다(2026-11-09). 입력칸에서 선택한 것을 따르면 모델이 달라 짝지어지지 않고,
 * 권한 방식이 달라 녹화할 때 섰던 승인 카드가 서지 않는다
 */
export const scenarioOptions = (scenario: Scenario): TurnOptions => ({
    model: scenario.model,
    ...(scenario.effort === undefined ? {} : { effort: scenario.effort }),
    // ⚠ 권한 방식을 적지 않은 시나리오는 묻는 쪽(「승인 요청」)으로 실행된다. 자동으로 두면 테이프의 도구가 묻지 않고 작업 폴더에서 진짜로 실행된다(보안 리뷰 2026-11-09)
    mode: scenario.mode ?? "default",
});

/**
 * 재생하는 세션에 테이프를 묶고 그 시나리오를 돌려준다. 이미 묶였으면 그대로 둔다(이어 말한 턴은 같은 테이프의 남은 줄로 답한다).
 * 새 DM 을 여는 시나리오는 세션의 첫 메시지(`prompt`)가 몇 번째 세션을 여는 메시지인지 보고 그 세션의 줄만 묶는다
 */
export const bindTape = (sessionId: string, name: string, root: string, prompt?: string): Scenario | undefined =>
{
    const bound = bindings.get(sessionId);

    if (bound !== undefined)
    {
        return bound.scenario;
    }

    const entry = listScenarios(root).find((candidate) => candidate.name === name);

    if (entry?.tape === undefined)
    {
        return undefined;
    }

    // ⚠ 테이프에 적힌 세션의 첫 메시지가 먼저다. 사람이 연 세션과 에이전트가 연 세션이 섞이면 여는 메시지의 턴이 세션의 번호와 어긋난다
    const recorded = prompt === undefined ? undefined : sessionOfPrompt(entry.tape.sessions, prompt);
    const opened = prompt === undefined ? 0 : sessionOpeners(entry.scenario).findIndex((opener) => opener.trim() === prompt.trim());
    const session = recorded ?? Math.max(0, opened);
    const calls = entry.tape.calls.filter((call) => (call.session ?? 0) === session);

    bindings.set(sessionId, { scenario: entry.scenario, calls, used: new Set(), drift: 0 });

    return entry.scenario;
};

/** 그 세션에서 테이프와 모양이 달랐던 요청의 수. 묶이지 않았으면 `undefined` 다 */
export const tapeDrift = (sessionId: string): number | undefined => bindings.get(sessionId)?.drift;

const bodyText = async (init: RequestInit | undefined): Promise<string> =>
    init?.body === undefined || init.body === null ? "" : new Response(init.body).text();

const replayFrom = (binding: Binding, route: string, requestText: string): Response =>
{
    binding.place = placeOf(requestText) ?? binding.place;

    const index = pickCall(binding.calls, binding.used, requestKeys(route, neutralize(requestText, binding.place)));
    const entry = index === undefined ? undefined : binding.calls[index];

    if (index === undefined || entry === undefined)
    {
        return Response.json({ type: "error", error: { type: "invalid_request_error", message: "테이프에 남은 답이 없어요. npm run record 로 이 시나리오를 다시 녹화해 주세요." } }, { status: 400 });
    }

    binding.used.add(index);

    if (entry.shape !== "" && drifted(entry.shape, requestShape(requestText)))
    {
        binding.drift += 1;
    }

    const body = unlabelIds(restore(entry.body, binding.place), idLabels(neutralize(requestText, binding.place)));

    return new Response(body, { status: entry.status, headers: { "content-type": entry.contentType } });
};

const recordPlaces: Map<string, string> = (holder.osPlaygroundTapePlaces ??= new Map());

/**
 * 녹화하는 파일마다 처음 본 차례로 매긴 세션의 번호. 새 DM 을 여는 시나리오의 줄에 몇 번째 세션인지 적는다.
 * ⚠ 비우지 않는다. `npm run record` 는 시나리오마다 서버를 새로 실행하므로 한 서버에서 같은 파일을 두 번 녹화하지 않는다
 */
const recordSessions: Map<string, Map<string, number>> = (holder.osPlaygroundTapeSessions ??= new Map());

const recordSessionOf = (file: string, sessionId: string): number =>
{
    const seen = recordSessions.get(file) ?? new Map<string, number>();
    const index = seen.get(sessionId) ?? seen.size;

    seen.set(sessionId, index);
    recordSessions.set(file, seen);

    return index;
};

/** 녹화하는 파일마다 첫 메시지를 적은 세션 */
const notedSessions: Map<string, Set<string>> = (holder.osPlaygroundTapeNoted ??= new Map());

/**
 * 녹화하는 동안 턴을 연 세션의 첫 메시지를 처음 한 번 적는다(2026-11-10). 세션의 번호는 호출 줄의 번호(`recordSessionOf`)와 같다.
 * 녹화하는 중이 아니면 아무것도 하지 않는다
 */
export const noteTapeSession = (sessionId: string, prompt: string, env: NodeJS.ProcessEnv = process.env): void =>
{
    const file = recordingFile(env);
    const noted = file === undefined ? undefined : (notedSessions.get(file) ?? new Set<string>());

    if (file === undefined || noted === undefined || noted.has(sessionId))
    {
        return;
    }

    noted.add(sessionId);
    notedSessions.set(file, noted);
    // ⚠ 첫 메시지는 견줄 키(`promptKey`)로 적는다. 절대 경로 · DB 번호가 테이프에 담겨 저장소에 들어가지 않게 한다(보안 리뷰 2026-11-10)
    appendFileSync(file, `${JSON.stringify({ kind: "session", session: recordSessionOf(file, sessionId), prompt: promptKey(prompt) })}\n`);
};

/**
 * 녹화하는 중인가. `KERNEL_MODEL_TAPE=record:<파일>` 이고 실물 모드이며 Vercel 밖일 때만 적는다. 적는 것은 그 서버를 지나는 모든 모델 호출이라,
 * 배포한 서버에 잘못 들어가면 조직의 대화가 서버의 디스크에 남기 때문이다(보안 리뷰 2026-11-09)
 */
const recordingFile = (env: NodeJS.ProcessEnv): string | undefined =>
    env.KERNEL_MODE === "real" && (env.VERCEL ?? "") === "" ? /^record:(.+)$/.exec(env.KERNEL_MODEL_TAPE ?? "")?.[1] : undefined;

const recordTo = async (file: string, sessionId: string, send: FetchLike, url: string | URL, init: RequestInit | undefined, route: string, requestText: string): Promise<Response> =>
{
    const place = placeOf(requestText) ?? recordPlaces.get(file);

    if (place !== undefined)
    {
        recordPlaces.set(file, place);
    }

    const { body: _body, ...rest } = init ?? {};
    const upstream = await send(url, { ...rest, ...(requestText === "" ? {} : { body: requestText }) });
    const raw = await upstream.text();
    const contentType = upstream.headers.get("content-type") ?? "application/json";
    const neutral = neutralize(requestText, place);
    const keys = requestKeys(route, neutral);
    const sessionNumber = recordSessionOf(file, sessionId);
    const body = labelIds(neutralize(mergeDeltas(raw), place), idLabels(neutral));
    const call: TapeCall = { kind: "call", route, model: keys.model, lastUser: keys.lastUser, shape: requestShape(requestText), status: upstream.status, contentType, body, ...(sessionNumber === 0 ? {} : { session: sessionNumber }) };

    appendFileSync(file, `${JSON.stringify(call)}\n`);

    return new Response(raw, { status: upstream.status, headers: { "content-type": contentType } });
};

/**
 * 대리 창구의 모델 경로에 끼우는 `send`. 테이프에 묶인 세션이면 테이프가 답하고, `KERNEL_MODEL_TAPE=record:<파일>` 이면 위로 보내고 적으며,
 * 둘 다 아니면 받은 것을 그대로 돌려준다
 */
export const tapedSend = (send: FetchLike, route: string, sessionId: string, env: NodeJS.ProcessEnv = process.env): FetchLike =>
{
    const binding = bindings.get(sessionId);
    const recording = recordingFile(env);

    if (binding === undefined && recording === undefined)
    {
        return send;
    }

    return async (url, init) =>
    {
        const requestText = await bodyText(init);

        return binding === undefined ? recordTo(recording ?? "", sessionId, send, url, init, route, requestText) : replayFrom(binding, route, requestText);
    };
};
