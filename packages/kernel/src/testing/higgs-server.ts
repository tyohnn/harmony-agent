import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";

/**
 * 진짜 Higgs 서버(`higgs-server` 실행 파일)를 메모리 저장소로 띄우는 시험 도우미. `HIGGS_BIN` 이 그 파일을 가리킬 때만 쓴다.
 * 저장소에 Rust 빌드를 넣지 않으므로 CI 에서는 건너뛴다. 쓰는 법은 `packages/kernel/CLAUDE.md` 의 Higgs 줄에 있다.
 */
export const HIGGS_SERVICE_KEY = "harmony-service-key-for-tests";

/** `HIGGS_BIN` 이 있고 그 파일이 있으면 그 경로, 아니면 `undefined` 다 */
export const higgsBin = (): string | undefined =>
{
    const bin = process.env.HIGGS_BIN;

    return bin !== undefined && existsSync(bin) ? bin : undefined;
};

const freePort = (): Promise<number> => new Promise((done) =>
{
    const server = createServer();
    server.listen(0, "127.0.0.1", () =>
    {
        const address = server.address();
        server.close(() => done(typeof address === "object" && address !== null ? address.port : 0));
    });
});

export interface HiggsServer
{
    readonly url: string;
    readonly stop: () => void;
}

/** 서버를 띄우고 받을 때까지 기다린다. `HIGGS_DATABASE_URL` 을 넘기지 않아 메모리 저장소이고, 멈추면 남는 것이 없다 */
export const startHiggsServer = async (bin: string): Promise<HiggsServer> =>
{
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("HIGGS_")));
    const child: ChildProcess = spawn(bin, [], { env: { ...env, HIGGS_ADDR: `127.0.0.1:${port}`, HIGGS_SECRET: "s".repeat(40), HIGGS_SERVICE_KEYS: `harmony=${HIGGS_SERVICE_KEY}` }, stdio: "ignore" });

    for (let tries = 0; tries < 100; tries += 1)
    {
        try
        {
            await fetch(`${url}/v1/tree`);

            return { url, stop: () => child.kill() };
        }
        catch
        {
            await new Promise((done) => setTimeout(done, 50));
        }
    }

    child.kill();
    throw new Error(`Higgs 서버(${bin})가 뜨지 않았어요`);
};
