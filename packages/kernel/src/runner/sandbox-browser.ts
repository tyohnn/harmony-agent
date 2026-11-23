import { sandboxNetworkPolicy, type Networking } from "@os-playground/agents";

import { GATE_PORT, STREAM_PORT, viewersFileWith, type ViewerEntry } from "./browser-gate";
import { queued } from "./queued";
import type { BrowserAction, BrowserEndpoint, BrowserHost, BrowserOpenRequest, RunnerSeat } from "./host";
import { BROWSER_DAEMON_ENV, BROWSER_EXECUTABLE, BROWSER_INSTALL_HOME, openRequest, sandboxName, type SandboxHostOptions } from "./sandbox";
import { aptOverHttps, ensureAgent, ensureRunner, frozenWhileWidened, NPM_REGISTRY, UBUNTU_ARCHIVE_HOSTS, withHosts } from "./sandbox-install";
import { ensured, SANDBOX_AGENT, SANDBOX_DEFAULT_HOME, SANDBOX_PATHS, utf8, type SandboxMachine } from "./sandbox-port";

/**
 * 자리의 브라우저(13b)의 샌드박스 쪽. 자리의 지속 샌드박스에 agent-browser 를 깔고(처음 한 번), 스트림을 고정 포트에 열고, 문지기를 띄운 뒤
 * 보기 목록에 키의 해시를 적고 문지기 포트의 공개 주소를 돌려준다
 * (`docs/decisions/2026-11-08-원격-브라우저는-자리의-샌드박스에서-agent-browser-로-띄우고-창은-그-스트림을-비춘다.md`).
 *
 * ⚠ **실행기와 같은 샌드박스를 켠다**(`openRequest`). 에이전트의 agent-browser 와 사람이 보는 스트림이 같은 데몬이어야 한다.
 * ⚠ **설치는 자리의 지속 디스크에 한 번이다.** 까는 동안만 npm 저장소와 Chrome 을 받을 호스트를 더 열고, 설치가 실패해도 환경의 정책으로 돌아간다
 *    (`finally`). 실행기 묶음을 다시 싣느라 npm 저장소를 연 경우도 같이 되돌린다. 그 사이에는 설치의 잠금을 쥐고 에이전트 사용자의 프로세스를 멈춰 둔다(`frozenWhileWidened`, 보안 리뷰 #36).
 *    환경마다의 기준 스냅숏이 서면 이 설치는 그리로 옮긴다.
 * ⚠ **같은 자리는 한 번에 하나만 연다.** 서버 프로세스 안에서는 자리마다 줄을 세우고(`seatTurns`), 다른 서버 인스턴스와는 샌드박스 안의 잠금(`BROWSER_INSTALL_LOCK`)으로
 *    설치를 하나로 만든다. 두 dnf 가 같은 캐시를 삭제하다 하나가 실패한 일이 있었다(2026-11-08 운영, 그때는 Amazon Linux).
 * ⚠ **데몬(과 Chromium)은 에이전트 사용자(`SANDBOX_AGENT`)로 실행된다**(보안 리뷰 #32). 에이전트의 셸이 호출하는 agent-browser 와 같은 데몬 · 소켓 · 프로필이어야 해서다.
 *    agent-browser 의 실행 파일과 Chromium 은 기본 사용자가 `.browser` 에 깔아 에이전트가 고치지 못하고, 데몬은 그 Chromium 을 실행 파일 경로로 띄운다.
 *    문지기와 보기 목록은 기본 사용자의 것이라 에이전트가 사람의 보기 키를 더하거나 문지기를 바꾸지 못한다.
 * ⚠ 문지기는 `runner.mjs browser-gate` 다. 실행기 묶음을 먼저 싣는다(`ensureRunner`). 포트가 이미 듣고 있으면 다시 띄우지 않는다.
 * ⚠ 샌드박스의 네트워크 정책은 브라우저에도 그대로 걸린다. Limited 환경에서 허용하지 않은 호스트는 브라우저로도 열리지 않는다(사람의 결정).
 */
export const AGENT_BROWSER_VERSION = "0.41.2";

/**
 * 설치하는 동안 여는 호스트. npm 저장소, agent-browser 가 Chrome for Testing 을 받는 곳, Ubuntu 의 패키지 저장소(apt)다.
 *
 * ⚠ Chrome for Testing 은 `storage.googleapis.com` 에서 받는다고 보았다(2026-11-08, agent-browser 문서는 「Chrome for Testing CDN」이라고만 적는다).
 *    이미지가 Amazon Linux 이던 때는 dnf 의 거울로 `*.amazonaws.com` 을 열었는데, 누구나 버킷을 만들 수 있는 호스트라 Ubuntu 로 옮기며 걷었다(2026-11-19).
 *    실물에서 막히면 `docs/findings.md` 에 적고 고친다.
 */
export const BROWSER_INSTALL_HOSTS: ReadonlyArray<string> = [NPM_REGISTRY, "storage.googleapis.com", "googlechromelabs.github.io", "edgedl.me.gvt1.com", ...UBUNTU_ARCHIVE_HOSTS];

const NPM_PREFIX = `${SANDBOX_PATHS.browser}/npm`;

const BIN = `${NPM_PREFIX}/bin/agent-browser`;

export const VIEWERS_FILE = `${SANDBOX_PATHS.browser}/viewers.json`;

/** 설치의 잠금. `mkdir` 이 원자적이라 폴더 하나로 쥔다. 기본 사용자의 자리라 에이전트가 쥐거나 풀지 못한다 */
export const BROWSER_INSTALL_LOCK = `${SANDBOX_PATHS.browser}/install.lock`;

/** 잠금을 기다리는 초. 처음 설치가 1분쯤이라 넉넉히 둔다 */
const LOCK_WAIT_SECONDS = 300;

/** 이보다 오래된 잠금은 쥔 쪽이 죽은 것으로 보고 걷는다(분) */
const LOCK_STALE_MINUTES = 15;

/** 잠금 스크립트가 「남이 이미 깔았다」고 끝나는 코드 */
const INSTALLED_BY_OTHER = 3;

/** 데몬을 호출할 때의 환경(에이전트 사용자). 데몬의 값은 실행기의 환경(`sandboxEnv`)과 같은 것을 쓴다 */
const browserEnv = (): Record<string, string> => ({ HOME: SANDBOX_PATHS.home, LANG: "C.UTF-8", ...BROWSER_DAEMON_ENV });

/**
 * 기본 사용자로 까는 동안의 환경. Chromium 은 이 HOME 밑에 받고 에이전트는 읽고 실행하기만 한다(`BROWSER_DAEMON_ENV` 의 실행 파일 경로).
 * ⚠ 에이전트의 HOME 에 받으면 지난 턴이 그 자리에 심어 둔 것을 넓힌 정책 아래에서 쓰거나 실행한다(보안 리뷰 #36)
 */
const installEnv = (): Record<string, string> => ({ HOME: BROWSER_INSTALL_HOME, LANG: "C.UTF-8" });

/** 데몬은 에이전트 사용자로 호출한다 */
const asAgent = { env: browserEnv(), user: SANDBOX_AGENT.name } as const;

/** agent-browser 와 Chromium 을 깐다. 표지(`version`)가 지금 버전이면 건너뛴다. 깔려고 정책을 넓혔으면 `true` 이고, 되돌리는 것은 호출한 쪽이다 */
const ensureBrowser = async (machine: SandboxMachine, policy: ReturnType<typeof sandboxNetworkPolicy>): Promise<boolean> =>
{
    const marker = `${SANDBOX_PATHS.browser}/version`;

    if ((await machine.readFile(marker))?.trim() === AGENT_BROWSER_VERSION)
    {
        return false;
    }

    if (!(await acquireInstallLock(machine, marker)))
    {
        return false;
    }

    try
    {
        await installBrowser(machine, policy, marker);
    }
    finally
    {
        await machine.run("rm", ["-rf", BROWSER_INSTALL_LOCK], {});
    }

    return true;
};

/**
 * 샌드박스 안의 설치 잠금을 쥔다. 다른 서버 인스턴스가 쥐고 있으면 풀리거나 표지가 지금 버전이 될 때까지 기다린다.
 * 쥐었으면 `true`, 그사이 남이 깔았으면 `false` 다. 기다리다 그만두면 던진다.
 */
const acquireInstallLock = async (machine: SandboxMachine, marker: string): Promise<boolean> =>
{
    const installed = `[ "$(cat ${marker} 2>/dev/null)" = "${AGENT_BROWSER_VERSION}" ]`;
    const result = await machine.run("bash", ["-c", [
        // ⚠ 새 샌드박스에는 `.browser` 가 아직 없다. 전에는 npm 의 `--prefix` 가 처음 만들었다
        `mkdir -p ${SANDBOX_PATHS.browser}`,
        `for _ in $(seq ${LOCK_WAIT_SECONDS}); do`,
        `    if ${installed}; then exit ${INSTALLED_BY_OTHER}; fi`,
        `    if mkdir ${BROWSER_INSTALL_LOCK} 2>/dev/null; then`,
        `        if ${installed}; then rmdir ${BROWSER_INSTALL_LOCK}; exit ${INSTALLED_BY_OTHER}; fi`,
        "        exit 0",
        "    fi",
        `    find ${BROWSER_INSTALL_LOCK} -maxdepth 0 -mmin +${LOCK_STALE_MINUTES} -exec rm -rf {} + 2>/dev/null || true`,
        "    sleep 1",
        "done",
        "echo \"브라우저를 까는 다른 턴을 기다리다 그만뒀어요\" >&2",
        "exit 1",
    ].join("\n")], {});

    if (result.exitCode === INSTALLED_BY_OTHER)
    {
        return false;
    }

    if (result.exitCode !== 0)
    {
        throw new Error(`브라우저 설치의 잠금을 쥐지 못했어요(${result.exitCode}): ${result.stderr.slice(-500)}`);
    }

    return true;
};

/** 잠금을 쥔 채로 깐다. 정책을 넓힌 채로 끝나고, 되돌리는 것은 호출한 쪽이다 */
const installBrowser = async (machine: SandboxMachine, policy: ReturnType<typeof sandboxNetworkPolicy>, marker: string): Promise<void> =>
{
    await machine.setNetwork(withHosts(policy, BROWSER_INSTALL_HOSTS));
    await ensured(machine, "npm", ["install", "-g", "--prefix", NPM_PREFIX, `agent-browser@${AGENT_BROWSER_VERSION}`, "--no-audit", "--no-fund", "--loglevel=error"], { env: installEnv() });
    // ⚠ 에이전트의 셸이 PATH 를 바꾸지 않고도 호출하게 한다
    await ensured(machine, "ln", ["-sf", BIN, "/usr/local/bin/agent-browser"], { sudo: true });
    // ⚠ `--with-deps` 는 Chromium 의 시스템 라이브러리를 apt 로 깐다. root 가 아니면 CLI 가 스스로 sudo 를 호출한다(agent-browser 문서).
    //    정책이 평문 http 를 막으므로 저장소 목록을 먼저 https 로 바꾼다(`APT_SOURCES`)
    await aptOverHttps(machine);
    await ensured(machine, BIN, ["install", "--with-deps"], { env: installEnv() });
    // 버전이 붙은 Chromium 의 자리를 고정 경로로 잇는다. 데몬은 이 경로로 띄운다
    await ensured(machine, "bash", ["-c", `ln -sfn "$(ls -d ${BROWSER_INSTALL_HOME}/.agent-browser/browsers/chrome-*/chrome | sort -V | tail -1)" ${BROWSER_EXECUTABLE}`], { env: installEnv() });
    await machine.writeFiles([{ path: marker, content: utf8(AGENT_BROWSER_VERSION) }]);
};

/** 스트림을 고정 포트에 연다. 데몬이 없으면 빈 쪽을 열어 띄운다 */
const ensureStream = async (machine: SandboxMachine): Promise<void> =>
{
    const status = await machine.run(BIN, ["stream", "status", "--json"], asAgent);

    if (status.exitCode !== 0)
    {
        await ensured(machine, BIN, ["open", "about:blank"], asAgent);
    }

    if (status.exitCode !== 0 || !status.stdout.includes(`"port":${STREAM_PORT}`))
    {
        // ⚠ 이미 그 포트로 열려 있으면 실패할 수 있어 종료 코드를 보지 않는다. 다음의 상태 확인이 대신한다
        await machine.run(BIN, ["stream", "enable", "--port", String(STREAM_PORT)], asAgent);
    }
};

/** 문지기 프로세스의 명령줄(명령줄의 맨 앞에 묶어 찾는다) */
const GATE_PROCESS = "^node .*runner.mjs browser-gate";

/** 떠 있는 문지기가 어느 실행기 묶음으로 떴는지 적는 표지. 기본 사용자의 자리다 */
export const GATE_VERSION_FILE = `${SANDBOX_PATHS.browser}/gate.version`;

/**
 * 문지기가 포트를 듣고 있지 않으면 띄운다. 듣고 있어도 자리에 깔린 실행기 묶음(`.runner/version`)과 다른 묶음으로 떠 있으면 내리고 다시 띄운다.
 * ⚠ 옛 문지기는 데스크톱(2026-11-23)을 모른다. 문지기는 샌드박스가 켜져 있는 동안 살아서, 묶음이 바뀌어도 저절로 바뀌지 않는다.
 */
export const ensureGate = async (machine: SandboxMachine): Promise<void> =>
{
    const bundle = (await machine.readFile(`${SANDBOX_PATHS.runner}/version`))?.trim() ?? "";
    const listening = await machine.run("bash", ["-c", `exec 3<>/dev/tcp/127.0.0.1/${GATE_PORT}`], {});

    if (listening.exitCode === 0)
    {
        if ((await machine.readFile(GATE_VERSION_FILE))?.trim() === bundle)
        {
            return;
        }

        // ⚠ 명령줄의 맨 앞에 묶는다. 이 스크립트의 명령줄에도 같은 글이 들어 있다.
        //    옛 문지기가 내려간 것을 확인하지 못하면 던진다. 표지를 새것으로 적은 채 옛 문지기가 남으면 다음 열기도 그것을 쓴다(보안 리뷰 2026-11-23)
        await ensured(machine, "bash", ["-c", [
            `pkill -f "${GATE_PROCESS}"`,
            `for _ in $(seq 50); do pgrep -f "${GATE_PROCESS}" >/dev/null || exit 0; sleep 0.1; done`,
            "exit 1",
        ].join("\n")], {});
    }

    await machine.spawn("node", [`${SANDBOX_PATHS.runner}/runner.mjs`, "browser-gate"], {
        cwd: SANDBOX_PATHS.browser,
        env: { HOME: SANDBOX_DEFAULT_HOME, OS_BROWSER_GATE_PORT: String(GATE_PORT), OS_BROWSER_STREAM_PORT: String(STREAM_PORT), OS_BROWSER_VIEWERS: VIEWERS_FILE },
    });
    // 새 문지기가 포트를 잡은 뒤에 표지를 적는다
    await ensured(machine, "bash", ["-c", `for _ in $(seq 50); do (exec 3<>/dev/tcp/127.0.0.1/${GATE_PORT}) 2>/dev/null && exit 0; sleep 0.1; done\nexit 1`], {});
    await machine.writeFiles([{ path: GATE_VERSION_FILE, content: utf8(bundle) }]);
};

/** 보기 목록에 이 사람의 키(해시)를 더한다. 만료된 줄은 걷는다. 브라우저와 데스크톱이 같은 목록을 쓴다 */
export const allowViewer = async (machine: SandboxMachine, viewer: ViewerEntry, now: number): Promise<void> =>
{
    const existing = await machine.readFile(VIEWERS_FILE);

    await machine.writeFiles([{ path: VIEWERS_FILE, content: utf8(viewersFileWith(existing, viewer, now)) }]);
};

/**
 * 주소를 열지 못한 이유(2026-11-08 실물). Limited 환경이 막은 호스트는 Chromium 이 이름을 풀지 못한다(`net::ERR_NAME_NOT_RESOLVED`).
 * 없는 주소도 같은 오류라 둘을 가르지 못한다. 스트림은 그대로 살아 있어 사이드 패널은 연결을 끊지 않고 이유만 보인다.
 */
export const navigationReason = (url: string, output: string): string =>
{
    const host = URL.canParse(url) ? new URL(url).hostname : url;

    if (output.includes("ERR_NAME_NOT_RESOLVED") || output.includes("ERR_BLOCKED") || output.includes("ERR_CONNECTION_REFUSED"))
    {
        return `${host} 페이지를 열지 못했어요. 없는 주소이거나 이 환경에서 막아 둔 주소예요.`;
    }

    return `${host} 페이지를 열지 못했어요. 잠시 뒤 다시 열어 주세요.`;
};

/** `https://…` 의 공개 주소를 WebSocket 의 주소로 */
export const streamUrlOf = (domain: string): string => domain.replace(/^http/u, "ws");

export const OLD_SANDBOX_REASON = "이 세션의 컴퓨터에서는 브라우저를 켤 수 없어요. 브라우저가 생기기 전에 세운 컴퓨터예요.";

export const ACTION_FAILED_REASON = "브라우저에서 그 일을 하지 못했어요. 잠시 뒤 다시 해 주세요.";

/** 사이드 패널이 시킨 일을 agent-browser 의 인자로. 탭 번호와 주소는 커널이 먼저 선택했다 */
export const actionArgs = (action: BrowserAction): ReadonlyArray<string> =>
{
    switch (action.kind)
    {
        case "back":
            return ["back"];
        case "forward":
            return ["forward"];
        case "tab-new":
            return action.url === undefined ? ["tab", "new"] : ["tab", "new", action.url];
        case "tab-select":
            return ["tab", action.tabId];
        case "tab-close":
            return ["tab", "close", action.tabId];
    }
};

export const OPEN_FAILED_REASON = "브라우저를 켜지 못했어요. 잠시 뒤 다시 연결해 주세요.";

/**
 * 자리마다 열기를 줄 세운다. 운영은 요청마다 호스트를 새로 만들므로(`runnerHost`) 줄은 서버 프로세스에 하나다.
 * 키는 샌드박스 이름이라 요청마다의 상태를 담지 않는다.
 */
export const seatTurns = queued();

export const sandboxBrowserHost = (options: SandboxHostOptions): BrowserHost =>
{
    return {
        open: (seat: RunnerSeat, request: BrowserOpenRequest): Promise<BrowserEndpoint> =>
        {
            const name = sandboxName(options.prefix, seat.key);

            return seatTurns(name, () => openSeat(options, seat, request, name));
        },
    };
};

const openSeat = async (options: SandboxHostOptions, seat: RunnerSeat, request: BrowserOpenRequest, name: string): Promise<BrowserEndpoint> =>
{
    const networking: Networking = seat.computer?.networking ?? { type: "limited" };

    try
    {
        const machine = await options.api.open(openRequest(name, seat));
        const domain = machine.domain(GATE_PORT);

        // ⚠ 13b 전에 포트 없이 세운 자리다. 이름 있는 샌드박스의 포트는 세울 때 정해져, 삭제하고 다시 세우기 전에는 열 수 없다
        if (domain === undefined)
        {
            return { kind: "unavailable", reason: OLD_SANDBOX_REASON };
        }

        const policy = sandboxNetworkPolicy({ networking, required: options.required });
        // ⚠ 이미 깔린 자리에서는 정책을 건드리지 않는다. 실행되는 턴이 연 MCP 호스트와 네트워크 시크릿의 헤더 주입이 그대로 남는다
        let widened = false;
        // ⚠ 넓히는 동안은 설치의 잠금을 쥐고 에이전트 사용자의 프로세스를 멈춘다(보안 리뷰 #36). 되돌린 뒤에야 다시 움직인다
        const installing = frozenWhileWidened(machine);
        const runner = frozenWhileWidened(machine);

        try
        {
            await ensureAgent(machine);
            // ⚠ 브라우저 설치는 남의 설치를 기다릴 수 있다. 실행기 때문에 넓힌 정책은 기다리기 전에 되돌리고 에이전트를 다시 움직인다

            if (await ensureRunner(runner.machine, options.bundle(), policy))
            {
                await machine.setNetwork(policy);
                await runner.thaw();
            }

            widened = await ensureBrowser(installing.machine, policy);
        }
        catch (error)
        {
            // 깔다가 멈춘 자리는 어디까지 넓혔는지 모르니 늘 되돌린다
            widened = true;
            throw error;
        }
        finally
        {
            if (widened)
            {
                // ⚠ 되돌리는 정책에는 턴의 MCP 호스트 · 시크릿이 없다. 깔던 동안 실행된 턴은 다음 턴에 제 정책을 다시 건다
                await machine.setNetwork(policy);
            }

            // ⚠ 정책을 되돌리지 못하면 멈춘 채 둔다. 넓힌 채로 에이전트를 움직이지 않는다
            await runner.thaw();
            await installing.thaw();
        }

        await ensureStream(machine);
        await allowViewer(machine, request.viewer, request.now);
        await ensureGate(machine);

        if (request.navigate !== undefined)
        {
            const navigated = await machine.run(BIN, ["open", request.navigate], asAgent);

            if (navigated.exitCode !== 0)
            {
                return { kind: "failed", reason: navigationReason(request.navigate, `${navigated.stderr}\n${navigated.stdout}`) };
            }
        }

        if (request.action !== undefined)
        {
            const done = await machine.run(BIN, actionArgs(request.action), asAgent);

            if (done.exitCode !== 0)
            {
                const url = request.action.kind === "tab-new" ? request.action.url : undefined;

                // ⚠ 오류의 글은 싣지 않는다. 새 탭의 주소가 막혔을 때만 주소 열기와 같은 이유를 준다
                return { kind: "failed", reason: url === undefined ? ACTION_FAILED_REASON : navigationReason(url, `${done.stderr}\n${done.stdout}`) };
            }
        }

        return { kind: "ready", url: streamUrlOf(domain) };
    }
    catch (error)
    {
        console.error(`[kernel] 자리의 브라우저를 켜지 못했어요(${name})`, error);

        // ⚠ 오류의 글은 창에 싣지 않는다. 명령의 stderr 는 샌드박스 안(모델이 고칠 수 있는 곳)에서 오고 안쪽 사정도 담는다
        return { kind: "failed", reason: OPEN_FAILED_REASON };
    }
};
