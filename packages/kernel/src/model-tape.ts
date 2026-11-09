import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import type { FetchLike } from "./egress";

/**
 * 모델 테이프(스파이크, 2026-11-09). 실행기의 클로드 코드가 대리 창구로 보낸 모델 호출과 그 답을 적고(`record`), 다시 돌 때는 모델 대신 적은 답을
 * 차례대로 돌려준다(`replay`). 모델의 말만 테이프에서 오고 도구 · 훅 · 승인 · 시스템 도구는 진짜로 돈다.
 *
 * ⚠ `KERNEL_MODEL_TAPE` 가 `record:<파일>` 이나 `replay:<파일>` 일 때만 켠다. 스파이크라 답을 다 받아 적은 뒤 돌려준다(스트림이 한 번에 온다).
 * ⚠ 재생은 같은 길 · 같은 모델의 아직 쓰지 않은 첫 줄을 고른다. 요청이 녹취와 다르면(도구 결과가 바뀌는 등) 답은 그대로 주고 어긋남만 센다.
 */
interface TapeEntry
{
    readonly route: string;
    readonly model: string;
    readonly requestHash: string;
    readonly lastUser: string;
    readonly status: number;
    readonly contentType: string;
    readonly body: string;
}

type Mode = { readonly kind: "record" | "replay"; readonly file: string };

const modeOf = (env: NodeJS.ProcessEnv): Mode | undefined =>
{
    const match = /^(record|replay):(.+)$/.exec(env.KERNEL_MODEL_TAPE ?? "");

    return match === null ? undefined : { kind: match[1] === "record" ? "record" : "replay", file: match[2] ?? "" };
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 요청에서 짝지을 것: 모델과, 마지막 사람 말의 앞부분(도구 결과면 그 종류) */
const keysOf = (text: string): { readonly model: string; readonly lastUser: string } =>
{
    try
    {
        const parsed: unknown = JSON.parse(text);
        const model = isRecord(parsed) && typeof parsed.model === "string" ? parsed.model : "";
        const messages = isRecord(parsed) && Array.isArray(parsed.messages) ? parsed.messages : [];
        const last: unknown = messages.at(-1);
        const content = isRecord(last) ? last.content : undefined;
        const lastUser = typeof content === "string" ? content.slice(0, 80) : JSON.stringify(content ?? null).slice(0, 80);

        return { model, lastUser };
    }
    catch
    {
        return { model: "", lastUser: "" };
    }
};

/**
 * 그 차례의 작업 폴더. 클로드 코드가 시스템 프롬프트의 환경 절에 적는다. 모델의 답(도구 입력의 경로)에는 녹취를 뜬 자리의 폴더가 박혀 있어,
 * 적을 때 `{{cwd}}` 로 바꾸고 재생할 때 지금 차례의 폴더로 되돌린다
 */
const CWD = "{{cwd}}";

const cwdOf = (requestText: string): string | undefined => /working directory: (\/[^\s\\"]+)/i.exec(requestText)?.[1];

const cwds = new Map<string, string>();

/**
 * 스트림 답의 조각을 블록마다 하나로 합친다. 도구 입력(`input_json_delta`)과 글(`text_delta`)이 잘게 나뉘어 와서 경로가 조각 사이에 갈라지기 때문이다.
 * 합친 조각은 그 블록의 `content_block_stop` 바로 앞에 낸다. 스트림이 아니면 그대로다
 */
const mergeDeltas = (body: string): string =>
{
    if (!body.includes("event: content_block_delta"))
    {
        return body;
    }

    const events = body.split("\n\n").filter((chunk) => chunk.trim() !== "");
    const pending = new Map<number, { type: string; key: string; text: string }>();
    const out: Array<string> = [];

    for (const chunk of events)
    {
        const data = chunk.split("\n").find((line) => line.startsWith("data: "));
        const parsed: unknown = data === undefined ? undefined : JSON.parse(data.slice(6));

        if (isRecord(parsed) && parsed.type === "content_block_delta" && typeof parsed.index === "number" && isRecord(parsed.delta))
        {
            const delta = parsed.delta;
            const key = delta.type === "input_json_delta" ? "partial_json" : delta.type === "text_delta" ? "text" : delta.type === "thinking_delta" ? "thinking" : undefined;
            const piece = key === undefined ? undefined : delta[key];

            if (key !== undefined && typeof delta.type === "string" && typeof piece === "string")
            {
                const held = pending.get(parsed.index) ?? { type: delta.type, key, text: "" };

                pending.set(parsed.index, { ...held, text: held.text + piece });

                continue;
            }
        }

        if (isRecord(parsed) && parsed.type === "content_block_stop" && typeof parsed.index === "number")
        {
            const held = pending.get(parsed.index);

            if (held !== undefined)
            {
                out.push(`event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: parsed.index, delta: { type: held.type, [held.key]: held.text } })}`);
                pending.delete(parsed.index);
            }
        }

        out.push(chunk);
    }

    return `${out.join("\n\n")}\n\n`;
};

const used = new Map<string, Set<number>>();

export const tapeStats = { served: 0, drifted: 0, recorded: 0, missing: 0 };

const readTape = (file: string): ReadonlyArray<TapeEntry> =>
    existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as TapeEntry) : [];

/** 대리 창구의 모델 길에 끼우는 `send`. 테이프가 꺼져 있으면 받은 것을 그대로 돌려준다 */
export const tapedSend = (send: FetchLike, route: string, env: NodeJS.ProcessEnv = process.env): FetchLike =>
{
    const mode = modeOf(env);

    if (mode === undefined)
    {
        return send;
    }

    return async (url, init) =>
    {
        const requestText = init?.body === undefined || init.body === null ? "" : await new Response(init.body).text();
        const keys = keysOf(requestText);
        const found = cwdOf(requestText);

        // ⚠ 작은 호출(토큰 세기 · 제목)은 환경 절을 싣지 않으니, 이 테이프에서 마지막으로 본 폴더를 쓴다
        if (found !== undefined)
        {
            cwds.set(mode.file, found);
        }

        // ⚠ 작업 폴더의 부모(자리)까지 바꿔 자리의 `drive/` 경로도 함께 옮긴다
        const cwd = cwds.get(mode.file)?.replace(/\/work$/, "");
        const neutral = cwd === undefined ? requestText : requestText.split(cwd).join(CWD);
        const requestHash = createHash("sha256").update(neutral).digest("hex").slice(0, 16);

        if (mode.kind === "record")
        {
            const { body: _body, duplex: _duplex, ...rest } = { ...init, duplex: undefined };
            const upstream = await send(url, { ...rest, ...(requestText === "" ? {} : { body: requestText }) });
            const raw = await upstream.text();
            const merged = mergeDeltas(raw);
            const body = cwd === undefined ? merged : merged.split(cwd).join(CWD);
            const entry: TapeEntry = { route, ...keys, requestHash, status: upstream.status, contentType: upstream.headers.get("content-type") ?? "", body };

            appendFileSync(mode.file, `${JSON.stringify(entry)}\n`);
            tapeStats.recorded += 1;

            return new Response(raw, { status: upstream.status, headers: { "content-type": entry.contentType } });
        }

        const tape = readTape(mode.file);
        const taken = used.get(mode.file) ?? new Set<number>();
        // ⚠ 클로드 코드는 제목 짓기와 본 차례를 나란히 부르므로 차례만으로는 짝이 바뀐다. 마지막 말의 앞부분이 가장 길게 같은 줄을 고르고, 같으면 앞선 줄이다
        const shared = (left: string, right: string): number =>
        {
            let at = 0;

            while (at < left.length && at < right.length && left[at] === right[at])
            {
                at += 1;
            }

            return at;
        };
        const index = tape.reduce((best, entry, at) =>
        {
            if (taken.has(at) || entry.route !== route || entry.model !== keys.model)
            {
                return best;
            }

            return best < 0 || shared(entry.lastUser, keys.lastUser) > shared(tape[best]?.lastUser ?? "", keys.lastUser) ? at : best;
        }, -1);

        used.set(mode.file, taken);

        if (index < 0)
        {
            tapeStats.missing += 1;
            console.error(`[tape] 테이프에 남은 답이 없어요: ${route} ${keys.model} ${keys.lastUser}`);

            return Response.json({ type: "error", error: { type: "api_error", message: "테이프에 남은 답이 없어요." } }, { status: 500 });
        }

        const entry = tape[index];

        taken.add(index);
        tapeStats.served += 1;

        if (entry !== undefined && entry.requestHash !== requestHash)
        {
            tapeStats.drifted += 1;
            console.error(`[tape] 요청이 녹취와 달라요(#${index}, ${route}, ${keys.lastUser})`);
        }

        const replayed = (entry?.body ?? "").split(CWD).join(cwd ?? CWD);

        return new Response(replayed, { status: entry?.status ?? 500, headers: { "content-type": entry?.contentType ?? "application/json" } });
    };
};
