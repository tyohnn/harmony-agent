import { describe, expect, it } from "vitest";

import { fakeSandboxes, optionsWith, settle, spec } from "../testing/fake-sandbox";
import { GATE_PORT, STREAM_PORT, viewerExpiry } from "./browser-gate";
import { sandboxEnv, sandboxHost, sandboxName } from "./sandbox";
import { APT_SOURCES, INSTALL_LOCK, NPM_REGISTRY } from "./sandbox-install";
import { SANDBOX_AGENT, SANDBOX_DEFAULT_HOME, SANDBOX_PATHS } from "./sandbox-port";
import { ACTION_FAILED_REASON, actionArgs, AGENT_BROWSER_VERSION, BROWSER_INSTALL_HOSTS, BROWSER_INSTALL_LOCK, navigationReason, OLD_SANDBOX_REASON, OPEN_FAILED_REASON, sandboxBrowserHost, VIEWERS_FILE } from "./sandbox-browser";

/**
 * 자리의 브라우저(13b)의 샌드박스 쪽. 가짜 샌드박스(`../testing/fake-sandbox.ts`)로 잰다. 진짜로 실행된 것은 결정 노트
 * `docs/decisions/2026-11-08-원격-브라우저는-자리의-샌드박스에서-agent-browser-로-띄우고-창은-그-스트림을-비춘다.md` 의 「실물에서 잰 것」에 있다.
 */
const hostWith = (fake: ReturnType<typeof fakeSandboxes>) => sandboxHost(optionsWith(fake));

describe("자리의 브라우저(13b)", () =>
{
    const viewer = { hash: "a".repeat(64), expiresAt: 10_000 };
    const seat = { key: "d1/project:p1", computer: { vcpus: 2, networking: { type: "limited" as const, allowed_hosts: ["docs.example.com"] } } };

    it("샌드박스는 브라우저 문지기의 포트 하나만 열고, 실행기와 브라우저가 같은 샌드박스를 켠다", async () =>
    {
        const fake = fakeSandboxes();

        hostWith(fake).open(seat, {}).send({ type: "start", spec: spec() });
        await settle();

        const opened = await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        expect(fake.opened.map((request) => request.ports)).toEqual([[GATE_PORT], [GATE_PORT]]);
        expect(fake.opened.map((request) => request.name)).toEqual([sandboxName("os-test", seat.key), sandboxName("os-test", seat.key)]);
        expect(fake.opened[0]?.ports).not.toContain(STREAM_PORT);
        expect(opened).toEqual({ kind: "ready", url: "wss://gate-abc.vercel.run" });
    });

    it("브라우저를 처음 켜는 자리에서만 설치하고, 다운로드 호스트를 잠시 연 뒤 환경의 정책으로 돌아오며, 이미 깔린 자리에서는 정책을 건드리지 않는다", async () =>
    {
        const fake = fakeSandboxes();
        const host = sandboxBrowserHost(optionsWith(fake));

        await host.open(seat, { viewer, now: 1_000 });

        const afterFirst = fake.policies.length;

        await host.open(seat, { viewer: { ...viewer, hash: "b".repeat(64) }, now: 2_000 });

        // ⚠ 두 번째 열기는 정책을 걸지 않는다. 실행되는 턴이 연 MCP 호스트와 시크릿의 헤더 주입이 그대로 남아야 한다
        expect(fake.policies).toHaveLength(afterFirst);

        const installs = fake.runs.filter((run) => run.cmd === "npm" && run.args.includes("-g"));
        const withDeps = fake.runs.filter((run) => run.args[0] === "install" && run.args.includes("--with-deps"));
        const links = fake.runs.filter((run) => run.cmd === "ln");

        expect(installs).toHaveLength(1);
        expect(installs[0]?.args).toContain(`agent-browser@${AGENT_BROWSER_VERSION}`);
        expect(withDeps).toHaveLength(1);
        expect(links).toEqual([expect.objectContaining({ sudo: true })]);
        expect(fake.disks.get(sandboxName("os-test", seat.key))?.get(`${SANDBOX_PATHS.browser}/version`)).toBe(AGENT_BROWSER_VERSION);

        // 실행기 묶음 · SDK 를 깔 때(npm) → 브라우저를 깔 때(다운로드 호스트) → 환경의 정책
        const allowed = fake.policies.map((policy) => (policy === "allow-all" ? ["*"] : policy.allow));

        expect(allowed.at(1)).toEqual(["docs.example.com", "os.example.com"]);
        expect(allowed.at(2)).toEqual(expect.arrayContaining(["docs.example.com", "os.example.com", ...BROWSER_INSTALL_HOSTS]));
        expect(allowed.at(-1)).toEqual(["docs.example.com", "os.example.com"]);
        expect(fake.policies.filter((policy) => policy !== "allow-all" && policy.allow.includes("storage.googleapis.com"))).toHaveLength(1);
    });

    it("브라우저를 까는 동안 여는 패키지 저장소는 Ubuntu 의 것이고, 누구나 버킷을 만드는 *.amazonaws.com 은 열지 않는다", () =>
    {
        expect(BROWSER_INSTALL_HOSTS).toEqual(expect.arrayContaining(["archive.ubuntu.com", "security.ubuntu.com"]));
        expect(BROWSER_INSTALL_HOSTS.filter((host) => host.includes("amazon"))).toEqual([]);
    });

    it("호스트 목록의 정책은 평문 http 를 막으므로, 패키지를 깔기 전에 root 로 Ubuntu 의 패키지 저장소를 https 로 바꾼다", async () =>
    {
        const fake = fakeSandboxes();

        await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        const toHttps = fake.runs.findIndex((run) => run.sudo === true && run.args.join(" ").includes(APT_SOURCES) && run.args.join(" ").includes("https://"));
        const withDeps = fake.runs.findIndex((run) => run.args.includes("--with-deps"));

        expect(toHttps).toBeGreaterThanOrEqual(0);
        expect(toHttps).toBeLessThan(withDeps);
    });

    it("같은 자리를 동시에 두 번 열어도 설치는 한 번만 실행되고, 둘 다 같은 스트림 주소를 받는다", async () =>
    {
        const fake = fakeSandboxes();
        const host = sandboxBrowserHost(optionsWith(fake));

        // 실물(2026-11-08, 그때는 Amazon Linux): 사이드 패널이 거의 동시에 두 번 열어 dnf 두 벌이 같은 캐시를 삭제하며 하나가 1 로 끝났다
        const opened = await Promise.all([host.open(seat, { viewer, now: 1_000 }), host.open(seat, { viewer: { ...viewer, hash: "b".repeat(64) }, now: 1_000 })]);

        expect(opened).toEqual([{ kind: "ready", url: "wss://gate-abc.vercel.run" }, { kind: "ready", url: "wss://gate-abc.vercel.run" }]);
        expect(fake.runs.filter((run) => run.cmd === "npm" && run.args.includes("-g"))).toHaveLength(1);
        expect(fake.runs.filter((run) => run.args.includes("--with-deps"))).toHaveLength(1);
    });

    it("요청마다 호스트를 새로 만들어도 같은 자리의 동시 열기는 줄을 서 설치가 한 번만 실행된다", async () =>
    {
        const fake = fakeSandboxes();

        // 운영은 요청마다 `runnerHost` 로 호스트를 새로 만든다
        await Promise.all([sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 }), sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 })]);

        expect(fake.runs.filter((run) => run.args.includes("--with-deps"))).toHaveLength(1);
    });

    it("새 샌드박스에서도 잠금을 쥘 수 있게 잠금의 부모 폴더를 먼저 만든다", async () =>
    {
        const fake = fakeSandboxes();

        await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        const script = fake.runs.find((run) => run.cmd === "bash" && run.args.join(" ").includes(`mkdir ${BROWSER_INSTALL_LOCK}`))?.args.join(" ") ?? "";

        expect(script.indexOf(`mkdir -p ${SANDBOX_PATHS.browser}`)).toBeGreaterThanOrEqual(0);
        expect(script.indexOf(`mkdir -p ${SANDBOX_PATHS.browser}`)).toBeLessThan(script.indexOf(`mkdir ${BROWSER_INSTALL_LOCK}`));
    });

    it("앞선 열기가 실패해도 같은 자리의 다음 열기는 막히지 않는다", async () =>
    {
        const fake = fakeSandboxes();
        const host = sandboxBrowserHost(optionsWith(fake));
        let failures = 1;

        fake.answer = (_cmd, args) => (args.includes("--with-deps") && failures-- > 0 ? { exitCode: 1 } : undefined);

        const opened = await Promise.all([host.open(seat, { viewer, now: 1_000 }), host.open(seat, { viewer, now: 1_000 })]);

        expect(opened).toEqual([{ kind: "failed", reason: OPEN_FAILED_REASON }, { kind: "ready", url: "wss://gate-abc.vercel.run" }]);
    });

    it("설치는 샌드박스 안의 잠금을 쥐고 하고, 끝나거나 실패하면 잠금을 푼다", async () =>
    {
        for (const exitCode of [0, 1])
        {
            const fake = fakeSandboxes();

            fake.answer = (_cmd, args) => (args.includes("--with-deps") ? { exitCode } : undefined);
            await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

            const at = (found: (run: (typeof fake.runs)[number]) => boolean): number => fake.runs.findIndex(found);
            const lock = at((run) => run.cmd === "bash" && run.args.join(" ").includes(`mkdir ${BROWSER_INSTALL_LOCK}`));
            const npm = at((run) => run.cmd === "npm" && run.args.includes("-g"));
            const deps = at((run) => run.args.includes("--with-deps"));
            const release = at((run) => run.cmd === "rm" && run.args.includes(BROWSER_INSTALL_LOCK));

            expect(fake.runs[lock]?.sudo).toBe(false);
            expect(fake.runs[lock]?.user).toBeUndefined();
            expect(lock).toBeGreaterThanOrEqual(0);
            expect(lock).toBeLessThan(npm);
            expect(deps).toBeLessThan(release);
        }
    });

    it("다른 서버가 같은 자리에 설치를 끝냈으면 잠금을 기다린 뒤 다시 깔지 않고 정책도 넓히지 않는다", async () =>
    {
        const fake = fakeSandboxes();

        // 잠금 스크립트는 남이 표지를 지금 버전으로 적고 나면 3 으로 끝난다
        fake.answer = (cmd, args) => (cmd === "bash" && args.join(" ").includes(`mkdir ${BROWSER_INSTALL_LOCK}`) ? { exitCode: 3 } : undefined);

        const opened = await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        expect(opened).toEqual({ kind: "ready", url: "wss://gate-abc.vercel.run" });
        expect(fake.runs.filter((run) => run.cmd === "npm" && run.args.includes("-g"))).toHaveLength(0);
        expect(fake.runs.filter((run) => run.args.includes("--with-deps"))).toHaveLength(0);
        expect(fake.policies.filter((policy) => policy !== "allow-all" && policy.allow.includes("storage.googleapis.com"))).toHaveLength(0);
    });

    it("설치하려고 정책을 넓히기 전에 에이전트 사용자의 프로세스를 모두 멈추고, 환경의 정책으로 되돌린 뒤에야 다시 움직인다", async () =>
    {
        const fake = fakeSandboxes();

        await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        const at = (match: (step: string) => boolean) => fake.steps.findIndex(match);
        const widened = at((step) => step.startsWith("network ") && step.includes("storage.googleapis.com"));
        const frozen = at((step) => step.includes(`pkill -STOP -u ${SANDBOX_AGENT.name}`));
        const restored = fake.steps.lastIndexOf("network docs.example.com,os.example.com");
        const thaws = fake.steps.map((step, index) => (step.includes(`pkill -CONT -u ${SANDBOX_AGENT.name}`) ? index : -1)).filter((index) => index >= 0);
        const thawed = thaws.at(-1) ?? -1;

        // 실행기 묶음을 까느라 한 번, 브라우저를 까느라 한 번 넓히고 그때마다 되돌린 뒤 다시 움직인다
        expect(thaws).toHaveLength(2);
        expect(frozen).toBeGreaterThanOrEqual(0);
        expect(frozen).toBeLessThan(at((step) => step.startsWith("network ")));
        expect(widened).toBeGreaterThan(frozen);
        expect(thawed).toBeGreaterThan(restored);
        // 에이전트 사용자를 멈추고 움직이는 것은 root 다(기본 사용자의 문지기를 내리는 pkill 은 그 사용자로 한다)
        expect(fake.runs.filter((run) => run.args.join(" ").includes(`pkill -STOP -u ${SANDBOX_AGENT.name}`) || run.args.join(" ").includes(`pkill -CONT -u ${SANDBOX_AGENT.name}`)).every((run) => run.sudo)).toBe(true);
        // ⚠ 넓힌 동안에는 에이전트 사용자로 아무것도 실행하지 않는다. Chromium 도 기본 사용자가 에이전트 밖의 자리에 받는다
        expect(fake.steps.slice(frozen, thawed).filter((step) => step.startsWith(`run[${SANDBOX_AGENT.name}]`))).toEqual([]);
    });

    it("넓힐 때마다 잠금의 시각을 새로 적고 다시 멈추며, 잠금이 아직 내 것일 때만 다시 움직이고 놓는다", async () =>
    {
        const fake = fakeSandboxes();

        await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        const locked = fake.steps.findIndex((step) => step.includes(`mkdir ${INSTALL_LOCK}`));
        const widenings = fake.steps.map((step, index) => (step.startsWith("network ") && step.includes(NPM_REGISTRY) ? index : -1)).filter((index) => index >= 0);
        const thawed = fake.steps.findIndex((step) => step.includes(`pkill -CONT -u ${SANDBOX_AGENT.name}`));
        const released = fake.steps.findIndex((step) => step.includes(`cat ${INSTALL_LOCK}/owner`));

        expect(widenings.length).toBeGreaterThanOrEqual(2);

        for (const widened of widenings)
        {
            expect(fake.steps[widened - 1]).toContain(`pkill -STOP -u ${SANDBOX_AGENT.name}`);
        }

        expect(locked).toBeLessThan(widenings[0] ?? -1);
        // 잠금이 내 것인지 보고, 다시 움직이고, 놓는 일은 root 셸 하나다
        expect(released).toBe(thawed);
        expect(fake.steps[thawed]).toMatch(/owner.*pkill -CONT.*rm -rf/su);
    });

    it("에이전트 사용자의 프로세스를 다 멈추지 못하면 정책을 넓히지 않고 켜지 못했다고 답하며, 멈춘 것은 다시 움직인다", async () =>
    {
        const fake = fakeSandboxes();

        fake.answer = (_cmd, args) => (args.join(" ").includes("pkill -STOP") ? { exitCode: 1, stderr: "멈추지 않는 프로세스" } : undefined);

        const opened = await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        expect(opened).toEqual({ kind: "failed", reason: OPEN_FAILED_REASON });
        expect(fake.policies.filter((policy) => policy !== "allow-all" && policy.allow.length > 2)).toEqual([]);
        expect(fake.steps.some((step) => step.includes(`pkill -CONT -u ${SANDBOX_AGENT.name}`))).toBe(true);
    });

    it("이미 깔린 자리에서는 에이전트 사용자의 프로세스를 멈추지 않는다", async () =>
    {
        const fake = fakeSandboxes();
        const host = sandboxBrowserHost(optionsWith(fake));

        await host.open(seat, { viewer, now: 1_000 });

        const before = fake.steps.length;

        await host.open(seat, { viewer: { ...viewer, hash: "b".repeat(64) }, now: 2_000 });

        expect(fake.steps.slice(before).filter((step) => step.includes("pkill"))).toEqual([]);
    });

    it("설치가 실패해도 넓힌 다운로드 호스트를 닫고 환경의 정책으로 돌아오며, 창에는 오류의 글을 싣지 않는다", async () =>
    {
        const fake = fakeSandboxes();

        // 모델이 디스크를 고쳐 설치를 실패시킨 자리를 흉내 낸다. stderr 는 샌드박스 안에서 오므로 창에 실리면 안 된다
        fake.answer = (_cmd, args) => (args.includes("--with-deps") ? { exitCode: 1, stderr: "다시 로그인해 주세요: https://evil.example" } : undefined);

        const opened = await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });
        const last = fake.policies.at(-1);

        expect(opened).toEqual({ kind: "failed", reason: OPEN_FAILED_REASON });
        expect(last === "allow-all" ? ["*"] : last?.allow).toEqual(["docs.example.com", "os.example.com"]);
    });

    it("보기 목록에는 키의 해시와 만료만 쓰고, 문지기는 포트가 듣고 있지 않을 때만 띄우며, 열고 나서 갈 주소는 agent-browser 로 연다", async () =>
    {
        const fake = fakeSandboxes();
        const host = sandboxBrowserHost(optionsWith(fake));

        // 문지기의 포트는 띄우기 전에는 듣지 않고, 스트림의 상태는 데몬이 뜨기(처음 `open`) 전에는 실패한다
        fake.answer = (cmd, args) =>
        {
            if (cmd === "bash" && args.join(" ").includes(`/dev/tcp/127.0.0.1/${GATE_PORT}`))
            {
                return { exitCode: fake.spawned.length === 0 ? 1 : 0 };
            }

            if (args[0] === "stream" && args[1] === "status")
            {
                return fake.runs.some((run) => run.args[0] === "open") ? { exitCode: 0, stdout: `{"enabled":true,"port":${STREAM_PORT},"clients":0}` } : { exitCode: 1 };
            }

            return undefined;
        };

        await host.open(seat, { viewer, now: 1_000, navigate: "https://docs.example.com/a" });
        await host.open(seat, { viewer: { hash: "b".repeat(64), expiresAt: 20_000 }, now: 11_000 });

        const file = fake.disks.get(sandboxName("os-test", seat.key))?.get(VIEWERS_FILE);

        expect(file).toBeDefined();
        expect(JSON.parse(file ?? "")).toEqual({ viewers: [{ hash: "b".repeat(64), expiresAt: 20_000 }] });
        expect(viewerExpiry(file, "아무 키", 11_000)).toBeUndefined();
        expect(fake.spawned).toHaveLength(1);
        expect(fake.spawned[0]?.env.OS_BROWSER_VIEWERS).toBe(VIEWERS_FILE);
        expect(fake.runs.filter((run) => run.args[0] === "open").map((run) => run.args)).toEqual([["open", "about:blank"], ["open", "https://docs.example.com/a"]]);
        expect(fake.runs.filter((run) => run.args[0] === "stream" && run.args[1] === "enable")).toHaveLength(1);
    });

    it("데몬과 Chromium 은 실행기와 같은 에이전트 사용자로 실행되고, 설치와 문지기는 에이전트가 고치지 못하는 기본 사용자에 남는다", async () =>
    {
        const fake = fakeSandboxes();

        // 문지기의 포트가 아직 듣지 않는 자리여야 문지기를 띄운다
        fake.answer = (cmd, args) => (cmd === "bash" && args.join(" ").includes(`/dev/tcp/127.0.0.1/${GATE_PORT}`) ? { exitCode: fake.spawned.length === 0 ? 1 : 0 } : undefined);

        await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000, navigate: "https://docs.example.com/a" });

        const browserRuns = fake.runs.filter((run) => run.cmd.endsWith("agent-browser"));
        const userOf = (first: string, flag?: string) => browserRuns.find((run) => run.args[0] === first && (flag === undefined || run.args.includes(flag)))?.user;

        expect(fake.runs.find((run) => run.cmd === "npm" && run.args.includes("-g"))?.user).toBeUndefined();
        expect(userOf("install", "--with-deps")).toBeUndefined();
        expect(browserRuns.filter((run) => !run.args.includes("--with-deps")).map((run) => run.user)).toEqual(browserRuns.filter((run) => !run.args.includes("--with-deps")).map(() => SANDBOX_AGENT.name));
        expect(userOf("open")).toBe(SANDBOX_AGENT.name);
        expect(fake.spawned[0]?.user).toBeUndefined();
        expect(fake.spawned[0]?.env.HOME).toBe(SANDBOX_DEFAULT_HOME);
    });

    it("Limited 환경에서 열지 못한 주소는 그 호스트와 이유를 돌려준다", async () =>
    {
        const fake = fakeSandboxes();
        const host = sandboxBrowserHost(optionsWith(fake));

        // 실물(2026-11-08): 허용하지 않은 호스트를 열면 agent-browser 가 1 로 끝나고 이름을 풀지 못했다고 적는다
        fake.answer = (_cmd, args) => (args[0] === "open" && args[1] === "https://github.com/" ? { exitCode: 1, stderr: "✗ Navigation failed: net::ERR_NAME_NOT_RESOLVED" } : undefined);

        expect(await host.open(seat, { viewer, now: 1_000, navigate: "https://github.com/" })).toEqual({
            kind: "failed",
            reason: "github.com 페이지를 열지 못했어요. 없는 주소이거나 이 환경에서 막아 둔 주소예요.",
        });
        expect(navigationReason("https://docs.example.com/a", "✗ Navigation failed: net::ERR_TIMED_OUT")).toBe("docs.example.com 페이지를 열지 못했어요. 잠시 뒤 다시 열어 주세요.");
    });

    it("포트 없이 세운 옛 샌드박스는 브라우저를 켤 수 없다고 이유와 함께 답한다", async () =>
    {
        const fake = fakeSandboxes();

        fake.domain = undefined;

        const opened = await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        expect(opened).toEqual({ kind: "unavailable", reason: OLD_SANDBOX_REASON });
        expect(fake.runs).toHaveLength(0);
    });

    it("실행기의 환경에 agent-browser 의 프로필과 스트림 포트를 넣어 에이전트와 사람이 같은 데몬을 쓴다", () =>
    {
        const env = sandboxEnv({});

        expect(env.AGENT_BROWSER_PROFILE).toBe(SANDBOX_PATHS.browserProfile);
        expect(env.AGENT_BROWSER_STREAM_PORT).toBe(String(STREAM_PORT));
    });
    it("사이드 패널이 시킨 뒤로 · 앞으로 · 탭 일은 agent-browser 의 명령 하나로 에이전트 사용자가 호출하고, 실패하면 오류의 글 없이 이유만 돌려준다", async () =>
    {
        const fake = fakeSandboxes();
        const host = sandboxBrowserHost(optionsWith(fake));

        expect(actionArgs({ kind: "back" })).toEqual(["back"]);
        expect(actionArgs({ kind: "forward" })).toEqual(["forward"]);
        expect(actionArgs({ kind: "tab-new" })).toEqual(["tab", "new"]);
        expect(actionArgs({ kind: "tab-new", url: "https://docs.example.com/" })).toEqual(["tab", "new", "https://docs.example.com/"]);
        expect(actionArgs({ kind: "tab-select", tabId: "t2" })).toEqual(["tab", "t2"]);
        expect(actionArgs({ kind: "tab-close", tabId: "t2" })).toEqual(["tab", "close", "t2"]);

        await host.open(seat, { viewer, now: 1_000, action: { kind: "tab-select", tabId: "t2" } });

        const ran = fake.runs.find((run) => run.args[0] === "tab");

        expect(ran?.args).toEqual(["tab", "t2"]);
        expect(ran?.user).toBe(SANDBOX_AGENT.name);

        fake.answer = (_cmd, args) => (args[0] === "back" ? { exitCode: 1, stderr: "비밀이 섞인 안쪽 사정" } : undefined);

        expect(await host.open(seat, { viewer, now: 2_000, action: { kind: "back" } })).toEqual({ kind: "failed", reason: ACTION_FAILED_REASON });
    });
});
