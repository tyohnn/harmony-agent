import { createServer, type IncomingMessage } from "node:http";

import { fakeGithub } from "./fake-github";

/**
 * e2e 가 띄우는 가짜 깃허브(2026-11-08). 창의 `KERNEL_GITHUB_API` · `KERNEL_GITHUB_WEB` 이 이 서버를 가리킨다.
 * API 는 `fakeGithub` 를 그대로 HTTP 로 내고, 웹은 설치 화면 하나만 둔다. 설치 화면은 묻지 않고 창의 콜백으로 바로 돌려보낸다.
 *
 * ⚠ 앱의 열쇠는 playwright 설정이 짓는다. 비밀 열쇠는 창이, 공개 열쇠는 이 서버가 받는다(`FAKE_GITHUB_PUBLIC_KEY`, PEM 을 base64 로).
 * ⚠ 설치 하나(번호 `FAKE_GITHUB_INSTALLATION`)에 저장소 둘이 닿고, 설치 화면을 지난 사람은 누구든 그 설치에 닿는다.
 */
const port = Number(process.env.FAKE_GITHUB_PORT ?? "3821");
const callback = process.env.FAKE_GITHUB_CALLBACK ?? "http://127.0.0.1:3801/api/github/callback";
const installationId = Number(process.env.FAKE_GITHUB_INSTALLATION ?? "77001");
const publicKey = Buffer.from(process.env.FAKE_GITHUB_PUBLIC_KEY ?? "", "base64").toString("utf8");
const CODE = "e2e-person";

const fake = fakeGithub(() => new Date(), { privateKey: "", publicKey });

fake.installations.set(installationId, {
    account: "e2e-org",
    type: "Organization",
    repositories: [
        { owner: "e2e-org", name: "web", defaultBranch: "main", branches: { main: "a".repeat(40) }, files: { "README.md": "# 웹\n" } },
        { owner: "e2e-org", name: "api", defaultBranch: "trunk", branches: { trunk: "b".repeat(40) }, files: { "README.md": "# API\n" }, private: true },
    ],
});
fake.people.set(CODE, [installationId]);

const bodyOf = async (request: IncomingMessage): Promise<string> =>
{
    const chunks: Array<Buffer> = [];

    for await (const chunk of request)
    {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }

    return Buffer.concat(chunks).toString("utf8");
};

const headersOf = (request: IncomingMessage): Record<string, string> =>
    Object.fromEntries(Object.entries(request.headers).flatMap(([key, value]) => (typeof value === "string" ? [[key, value]] : [])));

createServer((request, response) =>
{
    void (async (): Promise<void> =>
    {
        const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);

        if (url.pathname === "/health")
        {
            response.writeHead(200).end("ok");

            return;
        }

        if (/^\/apps\/[^/]+\/installations\/new$/.test(url.pathname))
        {
            const back = new URL(callback);

            back.searchParams.set("installation_id", String(installationId));
            back.searchParams.set("setup_action", "install");
            back.searchParams.set("code", CODE);
            back.searchParams.set("state", url.searchParams.get("state") ?? "");
            response.writeHead(302, { location: back.toString() }).end();

            return;
        }

        const method = request.method ?? "GET";
        const body = method === "GET" ? undefined : await bodyOf(request);
        const reply = await fake.deps.fetch(url.toString(), { method, headers: headersOf(request), ...(body === undefined ? {} : { body }) });

        response.writeHead(reply.status, Object.fromEntries(reply.headers.entries()));
        response.end(Buffer.from(await reply.arrayBuffer()));
    })();
}).listen(port, "127.0.0.1");
