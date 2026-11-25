import { createHash } from "node:crypto";

import { Schema } from "effect";

/**
 * Higgs(에이전트용 공유 드라이브)의 포트와 HTTP 어댑터(`docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`).
 *
 * 프로젝트 공간을 Higgs 에 두면 바이트와 이력은 Higgs 가 갖고, 드라이브의 줄은 Harmony 의 색인이다. 이 포트는 서비스 키로 세션을 열고 그 토큰으로
 * tree · 파일 · 조각 · commit 을 부른다.
 *
 * ⚠ **토큰은 서버 밖으로 나가지 않는다.** 실행기의 환경 · 명세 · 녹화 · 이벤트 · 서버 기록에 싣지 않는다. 실행기의 환경은 모델의 셸도 읽는다
 *    (`runner/CLAUDE.md`). 그래서 `HiggsSession` 은 로그에 찍혀도 토큰이 보이지 않게 `toJSON` 을 감춘다.
 */

export type HiggsAccessLevel = "read" | "read_write";

export interface HiggsAuthor
{
    /** 버전에 남길 쓴 이(`agent:<번호>` · `person:<번호>`) */
    readonly actor: string;
    /** 그 쓴 이가 누구를 대신했는가 */
    readonly onBehalfOf?: string;
}

export interface HiggsChunk
{
    readonly hash: string;
    readonly size: number;
}

/** tree 의 파일 하나. `hash` 는 파일 전체의 SHA-256 이다 */
export interface HiggsFile
{
    readonly path: string;
    readonly hash: string;
    readonly size: number;
    readonly chunks: ReadonlyArray<HiggsChunk>;
}

export type HiggsChange =
    | { readonly op: "put"; readonly path: string; readonly hash: string; readonly size: number; readonly chunks: ReadonlyArray<HiggsChunk> }
    | { readonly op: "delete"; readonly path: string };

export interface HiggsConflict
{
    readonly path: string;
    readonly kind: "content" | "delete_modify" | "path";
}

export type HiggsOutcome =
    | { readonly outcome: "committed"; readonly commit: string }
    | { readonly outcome: "unchanged"; readonly head: string }
    | { readonly outcome: "conflicted"; readonly head: string; readonly mine: string; readonly conflicts: ReadonlyArray<HiggsConflict> }
    | { readonly outcome: "requested"; readonly request: string; readonly protected: ReadonlyArray<string> };

/** 열린 세션. 토큰은 이 값 안에만 있다 */
export interface HiggsSession
{
    readonly drive: string;
    readonly base: string;
    readonly access: HiggsAccessLevel;
    /** 서버가 받는 조각의 위 끝 */
    readonly chunkMax: number;
    readonly token: string;
}

export interface HiggsOpen
{
    readonly drive: string;
    readonly access: HiggsAccessLevel;
    readonly author: HiggsAuthor;
    /** 지난 commit 에 연다. main 에서 닿지 않으면 세션을 열지 않는다 */
    readonly base?: string;
    /** 토큰의 수명(밀리초). 턴의 상한을 준다 */
    readonly ttlMs?: number;
}

/** Higgs 에 닿지 못했거나 서버가 오류로 답했다. 드라이브를 맞추지 못한 것으로 알리고 턴은 그대로 간다 */
export class HiggsUnavailable extends Error
{
    constructor(message: string)
    {
        super(message);
        this.name = "HiggsUnavailable";
    }
}

export interface HiggsSpaces
{
    /** 세션을 연다. 지난 commit(`base`)이 main 에서 닿지 않으면 `undefined` 다 */
    open(input: HiggsOpen): Promise<HiggsSession | undefined>;
    /** 세션의 base 에서 본 파일들 */
    tree(session: HiggsSession): Promise<ReadonlyArray<HiggsFile>>;
    /** 파일의 바이트. 조각과 파일의 해시를 확인한다 */
    read(session: HiggsSession, file: HiggsFile): Promise<Uint8Array>;
    /** 바이트를 조각으로 올리고 그 `put` 변경을 만든다 */
    put(session: HiggsSession, path: string, bytes: Uint8Array): Promise<HiggsChange>;
    /** 변경을 commit 한다. 세션 하나에 commit 하나다 */
    commit(session: HiggsSession, changes: ReadonlyArray<HiggsChange>, message: string): Promise<HiggsOutcome>;
}

export const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** 세션을 로그에 찍어도 토큰이 보이지 않게 한다 */
const sealed = (session: Omit<HiggsSession, "token">, token: string): HiggsSession =>
    Object.defineProperties({ ...session } as HiggsSession, {
        token: { value: token, enumerable: false },
        toJSON: { value: () => ({ ...session }), enumerable: false },
    });

const Chunk = Schema.Struct({ hash: Schema.String, size: Schema.Number });
const File = Schema.Struct({ path: Schema.String, hash: Schema.String, size: Schema.Number, chunks: Schema.Array(Chunk) });
const SessionReply = Schema.Struct({ token: Schema.String, scope: Schema.Struct({ base: Schema.String }), chunk: Schema.Struct({ max: Schema.Number }) });
const TreeReply = Schema.Struct({ files: Schema.Array(File) });
const UploadReply = Schema.Struct({ hash: Schema.String });
const Outcome = Schema.Union([
    Schema.Struct({ outcome: Schema.Literal("committed"), commit: Schema.String }),
    Schema.Struct({ outcome: Schema.Literal("unchanged"), head: Schema.String }),
    Schema.Struct({ outcome: Schema.Literal("conflicted"), head: Schema.String, mine: Schema.String, conflicts: Schema.Array(Schema.Struct({ path: Schema.String, kind: Schema.Literals(["content", "delete_modify", "path"]) })) }),
    Schema.Struct({ outcome: Schema.Literal("requested"), request: Schema.String, protected: Schema.Array(Schema.String) }),
]);

const decode = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, value: unknown): S["Type"] =>
{
    try
    {
        return Schema.decodeUnknownSync(schema)(value);
    }
    catch
    {
        throw new HiggsUnavailable("Higgs 의 답을 읽지 못했어요");
    }
};

export interface HiggsHttpOptions
{
    readonly url: string;
    /** 서비스 키. 서버 코드 밖으로 내보내지 않는다 */
    readonly serviceKey: string;
    readonly fetch?: typeof fetch;
}

/** Higgs 서버를 HTTP 로 부르는 어댑터 */
export const higgsHttp = (options: HiggsHttpOptions): HiggsSpaces =>
{
    const root = options.url.replace(/\/+$/, "");
    const send = options.fetch ?? fetch;

    const call = async (path: string, init: { readonly method: string; readonly bearer: string; readonly json?: unknown; readonly bytes?: Uint8Array }): Promise<Response> =>
    {
        const headers: Record<string, string> = { Authorization: `Bearer ${init.bearer}` };
        const request: RequestInit = { method: init.method, headers };
        if (init.json !== undefined)
        {
            headers["Content-Type"] = "application/json";
            request.body = JSON.stringify(init.json);
        }
        if (init.bytes !== undefined)
        {
            headers["Content-Type"] = "application/octet-stream";
            // ⚠ 창의 DOM 타입은 `ArrayBuffer` 위의 바이트만 본문으로 받는다. 복사해 그 모양으로 넘긴다
            request.body = init.bytes.slice();
        }
        try
        {
            return await send(`${root}${path}`, request);
        }
        catch
        {
            throw new HiggsUnavailable("Higgs 에 닿지 못했어요");
        }
    };

    const json = async (response: Response): Promise<unknown> =>
    {
        if (!response.ok)
        {
            throw new HiggsUnavailable(`Higgs 가 ${response.status} 로 답했어요`);
        }
        try
        {
            return await response.json();
        }
        catch
        {
            throw new HiggsUnavailable("Higgs 의 답을 읽지 못했어요");
        }
    };

    return {
        open: async (input) =>
        {
            const response = await call("/v1/sessions", {
                method: "POST",
                bearer: options.serviceKey,
                json: {
                    drive: input.drive,
                    paths: ["/"],
                    access: input.access,
                    author: { actor: input.author.actor, ...(input.author.onBehalfOf === undefined ? {} : { on_behalf_of: input.author.onBehalfOf }) },
                    ...(input.ttlMs === undefined ? {} : { ttl_ms: input.ttlMs }),
                    ...(input.base === undefined ? {} : { base: input.base }),
                },
            });
            if (response.status === 404 && input.base !== undefined)
            {
                return undefined;
            }
            const reply = decode(SessionReply, await json(response));

            return sealed({ drive: input.drive, base: reply.scope.base, access: input.access, chunkMax: reply.chunk.max }, reply.token);
        },
        tree: async (session) => decode(TreeReply, await json(await call("/v1/tree", { method: "GET", bearer: session.token }))).files,
        read: async (session, file) =>
        {
            const out = new Uint8Array(file.size);
            let at = 0;
            for (const chunk of file.chunks)
            {
                const response = await call(`/v1/chunks/${encodeURIComponent(chunk.hash)}`, { method: "GET", bearer: session.token });
                if (!response.ok)
                {
                    throw new HiggsUnavailable(`Higgs 가 ${response.status} 로 답했어요`);
                }
                const bytes = new Uint8Array(await response.arrayBuffer());
                if (bytes.length !== chunk.size || at + bytes.length > file.size || sha256(bytes) !== chunk.hash)
                {
                    throw new HiggsUnavailable("Higgs 가 준 조각이 달라요");
                }
                out.set(bytes, at);
                at += bytes.length;
            }
            if (at !== file.size || sha256(out) !== file.hash)
            {
                throw new HiggsUnavailable("Higgs 가 준 파일이 달라요");
            }
            return out;
        },
        put: async (session, path, bytes) =>
        {
            const chunks: HiggsChunk[] = [];
            for (let at = 0; at < bytes.length; at += session.chunkMax)
            {
                const piece = bytes.subarray(at, at + session.chunkMax);
                const reply = decode(UploadReply, await json(await call("/v1/chunks", { method: "POST", bearer: session.token, bytes: piece })));
                if (reply.hash !== sha256(piece))
                {
                    throw new HiggsUnavailable("Higgs 가 다른 조각 해시를 돌려줬어요");
                }
                chunks.push({ hash: reply.hash, size: piece.length });
            }
            return { op: "put", path, hash: sha256(bytes), size: bytes.length, chunks };
        },
        commit: async (session, changes, message) =>
            decode(Outcome, await json(await call("/v1/commits", { method: "POST", bearer: session.token, json: { changes, message } }))),
    };
};

/**
 * 배포에 넣은 Higgs. 포트와 드라이브 이름의 배포 머리(`higgsDriveName` 의 `prefix`)다. 커널의 설정(`KernelEnv.higgs`)에 실린다.
 *
 * ⚠ 서비스 키는 어댑터의 클로저 안에만 있다. 설정을 JSON 으로 찍어도 보이지 않는다.
 */
export interface HiggsInstall
{
    readonly spaces: HiggsSpaces;
    readonly prefix: string;
}

/** 배포 머리를 정하지 않은 배포의 머리. 로컬 개발이다 */
const LOCAL_PREFIX = "local-";

/** 배포에 `HIGGS_URL` · `HIGGS_SERVICE_KEY` 가 있으면 Higgs 를 쓴다. 없으면 `undefined` 다 */
export const higgsFromEnv = (env: Readonly<Record<string, string | undefined>>): HiggsSpaces | undefined =>
{
    const url = env.HIGGS_URL;
    const serviceKey = env.HIGGS_SERVICE_KEY;

    return url === undefined || url === "" || serviceKey === undefined || serviceKey === "" ? undefined : higgsHttp({ url, serviceKey });
};

/** 배포한 서버인가. Vercel 이거나 프로덕션 빌드다 */
const deployed = (env: Readonly<Record<string, string | undefined>>): boolean => (env.VERCEL !== undefined && env.VERCEL !== "") || env.NODE_ENV === "production";

/**
 * 배포의 Higgs(`HIGGS_URL` · `HIGGS_SERVICE_KEY` · `HIGGS_DRIVE_PREFIX`). 창이 뜰 때 `installHiggs` 로 넣는다. 두 값이 함께 없으면 `undefined` 이고
 * 새 프로젝트는 native 로 선다. 배포 머리를 주지 않으면 로컬 개발에서만 `local-` 이다.
 *
 * ⚠ 배포한 서버(`VERCEL` · `NODE_ENV=production`)가 머리를 주지 않으면 Higgs 를 켜지 않고 그 까닭을 서버 기록에 남긴다. `local-` 로 켜면 로컬 개발과 같은
 *    Higgs 의 같은 드라이브 이름을 써서 배포의 프로젝트 공간이 로컬의 것과 섞인다.
 */
export const higgsInstallFromEnv = (env: Readonly<Record<string, string | undefined>>): HiggsInstall | undefined =>
{
    const spaces = higgsFromEnv(env);
    const prefix = env.HIGGS_DRIVE_PREFIX;

    if (spaces === undefined)
    {
        return undefined;
    }

    if (prefix !== undefined && prefix !== "")
    {
        return { spaces, prefix };
    }

    if (deployed(env))
    {
        console.error("[kernel] 배포에 HIGGS_DRIVE_PREFIX 가 없어 Higgs 를 켜지 않았어요. 로컬 개발의 드라이브 이름(local-)과 섞이지 않게 배포마다 머리를 정해 주세요");

        return undefined;
    }

    return { spaces, prefix: LOCAL_PREFIX };
};
