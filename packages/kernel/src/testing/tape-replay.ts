import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { vi } from "vitest";

import { findRoot, localConfig, type KernelConfig } from "../config";
import { forgetSessions } from "../registry";
import { answerProxy } from "../turn-proxy";

/**
 * 테이프(`recordings/<이름>/`)로 진짜 턴을 실행하는 커널 시험의 받침(2026-11-18). 창의 재생과 같은 길이다: 세션의 첫 메시지에 맞는 테이프가 있으면
 * 실행기(`runner/main.ts`)와 클로드 코드가 진짜로 실행되고, 모델의 호출만 대리 창구(`answerProxy`)에서 테이프가 답한다. 도구 · 훅 · 승인 · 시스템 도구는
 * 진짜로 실행된다(`docs/decisions/2026-11-09-녹화는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-실행한다.md`).
 *
 * ⚠ **모델을 호출하지 않는다.** 테이프로 묶인 세션의 모델 길은 위로 보내지 않고, 키는 자리 키(`tape-replay`)라 묶음을 잃어도 위에서 닫힌다.
 * ⚠ 창의 라우트 `apps/shell/src/app/api/sessions/[id]/proxy/[...path]/route.ts` 자리에 이 파일의 작은 HTTP 서버가 선다. 주소는 `OS_PUBLIC_URL` 로 싣는다.
 * ⚠ 테이프를 찾는 뿌리는 저장소다(`recordings/`). 작업 폴더 · 홈 · 금고의 키는 시험마다 임시로 둔다. DB 는 커널의 메모리 DB 다.
 */
export interface TapeReplay
{
    readonly config: KernelConfig;
    readonly close: () => Promise<void>;
}

const headersOf = (request: IncomingMessage): Array<[string, string]> =>
    Object.entries(request.headers).flatMap(([name, value]) => (typeof value === "string" ? [[name, value] as [string, string]] : []));

/** 창의 대리 창구 라우트와 같은 일: 주소의 세션 · 길 조각과 요청을 `answerProxy` 에 넘기고 답(스트림)을 그대로 돌려준다 */
const proxyRoute = (config: () => KernelConfig) => (request: IncomingMessage, response: ServerResponse): void =>
{
    const chunks: Array<Buffer> = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () =>
    {
        const url = new URL(request.url ?? "/", "http://127.0.0.1");
        const route = /^\/api\/sessions\/([^/]+)\/proxy\/(.+)$/.exec(url.pathname);
        const body = chunks.length === 0 || request.method === "GET" ? undefined : Buffer.concat(chunks);
        const asked = new Request(url, { method: request.method ?? "GET", headers: headersOf(request), ...(body === undefined ? {} : { body }) });
        const answered = route === null
            ? Promise.resolve(Response.json({ error: "대리 창구가 아니에요." }, { status: 404 }))
            : answerProxy(decodeURIComponent(route[1] ?? ""), (route[2] ?? "").split("/").map(decodeURIComponent), asked, { env: config() });

        void answered.then(async (reply) =>
        {
            response.writeHead(reply.status, Object.fromEntries(reply.headers.entries()));

            const reader = reply.body?.getReader();

            for (let step = await reader?.read(); step !== undefined && !step.done; step = await reader?.read())
            {
                response.write(step.value);
            }

            response.end();
        });
    });
};

export const tapeReplay = async (prefix: string): Promise<TapeReplay> =>
{
    const scratch = mkdtempSync(join(tmpdir(), prefix));
    let config: KernelConfig | undefined;
    const server: Server = createServer(proxyRoute(() =>
    {
        if (config === undefined)
        {
            throw new Error("테이프의 설정이 아직 서지 않았다");
        }

        return config;
    }));

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;

    vi.stubEnv("KERNEL_WORKSPACES", join(scratch, "workspaces"));
    vi.stubEnv("KERNEL_HOMES", join(scratch, "homes"));
    vi.stubEnv("KERNEL_VAULT_KEY", Buffer.alloc(32, 7).toString("base64"));
    vi.stubEnv("OS_PUBLIC_URL", `http://127.0.0.1:${port}`);
    // ⚠ 키는 자리 키다. 실물 턴의 길을 열기만 하고, 테이프로 묶인 턴은 그 키를 다시 자리 키로 바꿔 봉인한다(`turns.ts` 의 `tapedConfig`)
    config = localConfig({ PATH: process.env.PATH, HOME: process.env.HOME, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0", ANTHROPIC_API_KEY: "tape-replay" }, findRoot(process.cwd()));

    return {
        config,
        close: async () =>
        {
            forgetSessions();
            await new Promise<void>((resolve) => server.close(() => resolve()));
            vi.unstubAllEnvs();
            rmSync(scratch, { recursive: true, force: true });
        },
    };
};
