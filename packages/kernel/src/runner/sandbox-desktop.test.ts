import { describe, expect, it } from "vitest";

import { fakeSandboxes, optionsWith, settle, spec } from "../testing/fake-sandbox";
import { sandboxHost, sandboxName } from "./sandbox";
import { AGENT_DESKTOP_VERSION, DESKTOP_ENV, DESKTOP_GUIDE, DESKTOP_INSTALL_HOSTS, DESKTOP_STAMP } from "./sandbox-desktop";
import { INSTALL_LOCK } from "./sandbox-install";
import { SANDBOX_AGENT, SANDBOX_PATHS } from "./sandbox-port";
import { sandboxBrowserHost } from "./sandbox-browser";

/**
 * 자리의 데스크톱(2026-11-20). 모든 자리의 샌드박스에 가상 화면 · 창 관리자 · 접근성 버스와 agent-desktop 을 깔고, 에이전트가 Bash 로 부른다.
 * 가짜 샌드박스(`../testing/fake-sandbox.ts`)로 잰다. 진짜로 실행된 것은 `docs/findings.md` 「자리의 데스크톱」에 있다.
 */
const seat = { key: "d1/project:p1", computer: { vcpus: 2, networking: { type: "limited" as const, allowed_hosts: ["docs.example.com"] } } };

const openTurn = async (fake: ReturnType<typeof fakeSandboxes>): Promise<void> =>
{
    sandboxHost(optionsWith(fake)).open(seat, {}).send({ type: "start", spec: spec() });
    await settle();
};

/** 실행기에 보낸 첫 말(`start`)의 덧붙일 시스템 프롬프트 */
const startPrompt = (fake: ReturnType<typeof fakeSandboxes>): string =>
{
    const line = fake.spawned[0]?.input[0] ?? "";
    const parsed: unknown = line === "" ? undefined : JSON.parse(line);

    return typeof parsed === "object" && parsed !== null && "spec" in parsed && typeof parsed.spec === "object" && parsed.spec !== null
        && "appendSystemPrompt" in parsed.spec && typeof parsed.spec.appendSystemPrompt === "string" ? parsed.spec.appendSystemPrompt : "";
};

const installs = (fake: ReturnType<typeof fakeSandboxes>) => fake.runs.filter((run) => run.cmd === "apt-get" && run.args[0] === "install" && run.args.includes("xvfb"));

describe("자리의 데스크톱", () =>
{
    it("처음 켠 자리에서만 데스크톱을 깔고, 까는 동안만 Ubuntu 저장소와 npm 을 열었다가 환경의 정책으로 돌아온다", async () =>
    {
        const fake = fakeSandboxes();

        await openTurn(fake);

        const afterFirst = installs(fake).length;

        await openTurn(fake);

        expect(afterFirst).toBe(1);
        expect(installs(fake)).toHaveLength(1);
        expect(fake.disks.get(sandboxName("os-test", seat.key))?.get(`${SANDBOX_PATHS.desktop}/version`)).toBe(DESKTOP_STAMP);

        const allowed = fake.policies.map((policy) => (policy === "allow-all" ? ["*"] : policy.allow));

        expect(allowed.some((hosts) => DESKTOP_INSTALL_HOSTS.every((host) => hosts.includes(host)))).toBe(true);
        expect(allowed.at(-1)).toEqual(["docs.example.com", "os.example.com"]);
    });

    it("데스크톱 꾸러미와 agent-desktop 은 root 로 깔아 에이전트 사용자가 고치지 못한다 — 고친 실행 파일로 다음 사람의 턴을 가로채지 못하게", async () =>
    {
        const fake = fakeSandboxes();

        await openTurn(fake);

        const packages = installs(fake)[0];
        const npm = fake.runs.find((run) => run.args.join(" ").includes(`agent-desktop@${AGENT_DESKTOP_VERSION}`));

        expect(packages?.sudo).toBe(true);
        expect(packages?.user).toBeUndefined();
        expect(npm?.sudo).toBe(true);
        expect(npm?.user).toBeUndefined();
        expect(packages?.args.join(" ")).toContain("fonts-noto-cjk");
    });

    it("까는 동안 에이전트 사용자의 프로세스는 멈춰 있다 — 넓힌 정책 아래에서 에이전트가 실행되지 않는다", async () =>
    {
        const fake = fakeSandboxes();

        await openTurn(fake);

        const widened = fake.steps.findIndex((step) => step.startsWith("network") && DESKTOP_INSTALL_HOSTS.every((host) => step.includes(host)));
        const frozen = fake.steps.findIndex((step, index) => index < widened && step.includes(`pkill -STOP -u ${SANDBOX_AGENT.name}`));
        const restored = fake.steps.findIndex((step, index) => index > widened && step === "network docs.example.com,os.example.com");
        const asAgent = fake.steps.findIndex((step) => step.startsWith(`run[${SANDBOX_AGENT.name}]`));

        expect(frozen).toBeGreaterThanOrEqual(0);
        expect(restored).toBeGreaterThan(widened);
        expect(asAgent).toBeGreaterThan(restored);
    });

    it("가상 화면 · 창 관리자 · 접근성 버스는 에이전트 사용자로 띄우고, 이미 떠 있으면 다시 띄우지 않으며, 띄운 뒤 셸을 남기지 않는다", async () =>
    {
        const fake = fakeSandboxes();

        await openTurn(fake);

        const start = fake.runs.find((run) => run.user === SANDBOX_AGENT.name && run.args.join(" ").includes("Xvfb"));
        const script = start?.args.join(" ") ?? "";

        expect(start?.sudo).toBe(false);
        expect(script).toContain("openbox");
        expect(script).toContain("at-spi-bus-launcher");
        expect(script).toMatch(/pgrep -u [^ ]+ -x Xvfb .*\|\|/s);
        // ⚠ 띄우는 스크립트의 명령줄에 걸리지 않게 명령줄의 맨 앞에 묶어 찾는다
        expect(script).toContain('pgrep -u os-agent -f "^dbus-daemon --session"');
        // ⚠ 띄운 프로세스마다 하위 셸이 남지 않게 뒤로 보내는 것은 띄우는 명령 하나다
        expect(script).not.toMatch(/\|\| setsid/);
        expect(script).toContain("|| { setsid nohup openbox >/dev/null 2>&1 & }");
        // ⚠ 띄우는 명령은 늘 성공하므로 화면의 소켓이 섰는지로 끝내야 「뜬 턴」을 가린다
        expect(script.trimEnd().endsWith("[ -S /tmp/.X11-unix/X99 ]")).toBe(true);
    });

    it("데스크톱이 뜬 턴은 실행기의 환경에 화면 번호와 D-Bus 주소를, 시스템 프롬프트의 맨 뒤에 데스크톱의 안내를 싣는다", async () =>
    {
        const fake = fakeSandboxes();

        await openTurn(fake);

        expect(fake.spawned[0]?.env).toMatchObject(DESKTOP_ENV);
        expect(startPrompt(fake).endsWith(DESKTOP_GUIDE)).toBe(true);
        expect(DESKTOP_ENV.DBUS_SESSION_BUS_ADDRESS.startsWith(`unix:path=${SANDBOX_PATHS.home}/`)).toBe(true);
    });

    it("데스크톱은 브라우저와 같은 설치의 잠금 안에서 깐다 — 같은 자리에서 apt 둘이 함께 돌지 않게", async () =>
    {
        const fake = fakeSandboxes();

        await openTurn(fake);
        await sandboxBrowserHost(optionsWith(fake)).open(seat, { viewer: { hash: "a".repeat(64), expiresAt: 10_000 }, now: 1_000 });

        const taken = fake.steps.findIndex((step) => step.includes(`mkdir ${INSTALL_LOCK}`));
        const desktop = fake.steps.findIndex((step) => step.startsWith("run apt-get install") && step.includes("xvfb"));
        const released = fake.steps.findIndex((step, index) => index > desktop && step.includes(`rm -rf ${INSTALL_LOCK}`));
        const browser = fake.steps.findIndex((step) => step.includes("--with-deps"));
        const takenAgain = fake.steps.findIndex((step, index) => index > released && step.includes(`mkdir ${INSTALL_LOCK}`));

        expect(taken).toBeGreaterThanOrEqual(0);
        expect(desktop).toBeGreaterThan(taken);
        expect(released).toBeGreaterThan(desktop);
        expect(takenAgain).toBeGreaterThan(released);
        expect(browser).toBeGreaterThan(takenAgain);
    });

    it("데스크톱을 깔지 못해도 턴은 실행되고, 그 턴에는 데스크톱의 환경과 안내를 싣지 않으며, 그 이유는 서버 기록에만 남는다 — 없는 도구를 부르지 않게", async () =>
    {
        const fake = fakeSandboxes();

        fake.answer = (cmd, args) => (cmd === "apt-get" && args[0] === "install" ? { exitCode: 100, stderr: "E: Unable to locate package xvfb" } : undefined);
        await openTurn(fake);

        expect(fake.spawned).toHaveLength(1);
        expect(fake.disks.get(sandboxName("os-test", seat.key))?.get(`${SANDBOX_PATHS.desktop}/version`)).toBeUndefined();
        expect(fake.runs.some((run) => run.user === SANDBOX_AGENT.name && run.args.join(" ").includes("Xvfb"))).toBe(false);
        expect(fake.spawned[0]?.env).not.toHaveProperty("DISPLAY");
        expect(startPrompt(fake)).not.toContain(DESKTOP_GUIDE);
    });

    it("깔았어도 띄우지 못한 턴에는 데스크톱의 환경과 안내를 싣지 않고 턴은 실행된다", async () =>
    {
        const fake = fakeSandboxes();

        fake.answer = (cmd, args) => (cmd === "bash" && args.join(" ").includes("Xvfb") ? { exitCode: 1, stderr: "Xvfb: 화면을 열지 못함" } : undefined);
        await openTurn(fake);

        expect(fake.spawned).toHaveLength(1);
        expect(fake.spawned[0]?.env).not.toHaveProperty("DBUS_SESSION_BUS_ADDRESS");
        expect(startPrompt(fake)).not.toContain(DESKTOP_GUIDE);
    });

    it("기본 앱(텍스트 편집기 · 파일 관리자 · 계산기 · 터미널 · LibreOffice 문서 · 표 · 발표)과 VNC 서버를 데스크톱과 함께 root 로 깐다", async () =>
    {
        const fake = fakeSandboxes();

        await openTurn(fake);

        const packages = installs(fake)[0];

        expect(packages?.sudo).toBe(true);
        expect(packages?.args).toEqual(expect.arrayContaining(["mousepad", "pcmanfm", "galculator", "lxterminal", "libreoffice-writer", "libreoffice-calc", "libreoffice-impress", "libreoffice-gtk3", "x11vnc"]));
    });

    it("까는 꾸러미가 바뀌면 이미 깐 자리도 다음 턴에 다시 깐다 — 표지가 꾸러미 목록을 담는다", async () =>
    {
        const fake = fakeSandboxes();
        const name = sandboxName("os-test", seat.key);

        // 앱이 없던 때의 표지(agent-desktop 의 버전만)를 남긴 자리
        fake.disks.set(name, new Map([[`${SANDBOX_PATHS.desktop}/version`, AGENT_DESKTOP_VERSION]]));
        await openTurn(fake);

        expect(installs(fake)).toHaveLength(1);
        expect(fake.disks.get(name)?.get(`${SANDBOX_PATHS.desktop}/version`)).toBe(DESKTOP_STAMP);
        expect(DESKTOP_STAMP).not.toBe(AGENT_DESKTOP_VERSION);
    });

    it("VNC 서버(누르는 쪽 · 보기 전용 쪽)는 에이전트 사용자로 127.0.0.1 에서만 듣고, 이미 떠 있으면 다시 띄우지 않는다", async () =>
    {
        const fake = fakeSandboxes();

        await openTurn(fake);

        const start = fake.runs.find((run) => run.user === SANDBOX_AGENT.name && run.args.join(" ").includes("x11vnc"));
        const script = start?.args.join(" ") ?? "";

        expect(script).toContain('pgrep -u os-agent -f "^x11vnc .*-rfbport 5900 " >/dev/null || { setsid nohup x11vnc -display :99 -localhost -rfbport 5900 -forever -shared -nopw -quiet >');
        expect(script).toContain('pgrep -u os-agent -f "^x11vnc .*-rfbport 5901 " >/dev/null || { setsid nohup x11vnc -display :99 -localhost -rfbport 5901 -forever -shared -nopw -quiet -viewonly >');
    });
});
