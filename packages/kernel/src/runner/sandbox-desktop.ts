import type { SandboxNetworkPolicy } from "@os-playground/agents";

import { aptOverHttps, NPM_REGISTRY, UBUNTU_ARCHIVE_HOSTS, withHosts } from "./sandbox-install";
import { ensured, SANDBOX_AGENT, SANDBOX_PATHS, utf8, type SandboxMachine } from "./sandbox-port";

/**
 * 자리의 데스크톱(2026-11-19). 모든 자리의 샌드박스에 가상 화면(Xvfb) · 창 관리자(openbox) · 접근성 버스(AT-SPI)와 agent-desktop 을 깔고,
 * 턴마다 에이전트 사용자로 띄운다. 에이전트는 Bash 로 `agent-desktop` 을 부르고, 화면 번호와 D-Bus 주소는 실행기의 환경(`DESKTOP_ENV`)에 실려 있다.
 *
 * ⚠ **꾸러미와 agent-desktop 은 root 로 깐다.** 에이전트 사용자는 그 실행 파일을 고치지 못해, 지난 턴이 고친 도구로 다음 사람의 턴을 가로채지 못한다.
 * ⚠ **까는 동안은 실행기 묶음과 같은 설치의 잠금 안이다**(`frozenWhileWidened` 가 돌려준 `machine` 으로 부른다). 정책을 넓힌 동안 에이전트 사용자의
 *    프로세스는 멈춰 있고, 브라우저의 설치(같은 잠금)와 apt 가 함께 돌지 않는다.
 * ⚠ **깔지 못해도 턴은 실행된다.** 이유는 서버 기록에만 남기고, 표지를 쓰지 않아 다음 턴이 다시 깐다.
 * ⚠ 앱은 아직 깔지 않는다(사람의 결정, 다음 단계). 창 관리자가 없으면 agent-desktop 이 창의 종류를 증명하지 못해 거절한다(2026-11-19 실물).
 * ⚠ 사람이 이 화면을 보는 길은 아직 없다. 바깥으로 여는 포트는 브라우저 문지기 하나 그대로다.
 */
export const AGENT_DESKTOP_VERSION = "1.3.1";

/** 까는 꾸러미. 한글 글꼴은 이미지에 없어(2026-11-19 실물) 함께 깐다 */
export const DESKTOP_PACKAGES: ReadonlyArray<string> = ["xvfb", "openbox", "dbus", "at-spi2-core", "fonts-noto-cjk"];

/** 까는 동안 더 여는 호스트. Ubuntu 의 패키지 저장소와 npm 저장소뿐이다 */
export const DESKTOP_INSTALL_HOSTS: ReadonlyArray<string> = [...UBUNTU_ARCHIVE_HOSTS, NPM_REGISTRY];

/** 화면 크기 */
const SCREEN = "1280x800x24";

/** 에이전트 사용자의 D-Bus 소켓. 그 사용자의 HOME(700) 아래라 다른 사용자는 붙지 못한다 */
const BUS_SOCKET = `${SANDBOX_PATHS.home}/.desktop/bus`;

/** 실행기와 에이전트의 셸이 읽는 데스크톱의 환경 */
export const DESKTOP_ENV = {
    DISPLAY: ":99",
    DBUS_SESSION_BUS_ADDRESS: `unix:path=${BUS_SOCKET}`,
} as const;

const MARKER = `${SANDBOX_PATHS.desktop}/version`;

/**
 * 데스크톱을 깐다. 표지가 지금 버전이면 건너뛴다. 데스크톱이 있으면 `true`, 깔지 못했으면 `false` 다(던지지 않는다).
 * 넓힌 정책을 되돌리는 것은 호출한 쪽이다.
 */
export const ensureDesktop = async (machine: SandboxMachine, policy: SandboxNetworkPolicy): Promise<boolean> =>
{
    if ((await machine.readFile(MARKER))?.trim() === AGENT_DESKTOP_VERSION)
    {
        return true;
    }

    try
    {
        const apt = { sudo: true, env: { DEBIAN_FRONTEND: "noninteractive" } } as const;

        await machine.setNetwork(withHosts(policy, DESKTOP_INSTALL_HOSTS));
        await aptOverHttps(machine);
        await ensured(machine, "apt-get", ["update", "-q"], apt);
        await ensured(machine, "apt-get", ["install", "-y", "-q", "--no-install-recommends", ...DESKTOP_PACKAGES], apt);
        await ensured(machine, "npm", ["install", "-g", "--prefix", "/usr/local", `agent-desktop@${AGENT_DESKTOP_VERSION}`, "--no-audit", "--no-fund", "--loglevel=error"], { sudo: true });
        await machine.writeFiles([{ path: MARKER, content: utf8(AGENT_DESKTOP_VERSION) }]);

        return true;
    }
    catch (error)
    {
        // ⚠ 명령의 stderr 는 샌드박스 안에서 온다. 창에는 싣지 않고 서버 기록에만 남긴다
        console.error(`[kernel] 자리에 데스크톱을 깔지 못했어요(${machine.name}): ${error instanceof Error ? error.message : String(error)}`);

        return false;
    }
};

/**
 * 가상 화면 · D-Bus · 접근성 버스 · 창 관리자를 에이전트 사용자로 띄운다. 이미 떠 있는 것은 다시 띄우지 않는다.
 * ⚠ 넓힌 정책을 되돌리고 설치의 잠금을 놓은 뒤에 부른다. 에이전트 사용자의 명령은 그 잠금이 풀릴 때까지 기다린다(`asUser`).
 */
export const startDesktop = async (machine: SandboxMachine): Promise<void> =>
{
    const { name } = SANDBOX_AGENT;
    // ⚠ `&` 를 중괄호 안에 둔다. `a || b &` 는 목록 전체를 하위 셸로 보내 그 셸이 띄운 프로세스의 부모로 남는다(2026-11-20 실물)
    const spawn = (command: string): string => `{ setsid nohup ${command} >/dev/null 2>&1 & }`;

    await ensured(machine, "bash", ["-c", [
        `mkdir -p ${SANDBOX_PATHS.home}/.desktop`,
        `pgrep -u ${name} -x Xvfb >/dev/null || ${spawn(`Xvfb ${DESKTOP_ENV.DISPLAY} -screen 0 ${SCREEN} -nolisten tcp`)}`,
        // 창 관리자 · 접근성 버스는 화면에 붙으므로 화면의 소켓이 설 때까지 잠시 기다린다
        "for _ in $(seq 50); do [ -S /tmp/.X11-unix/X99 ] && break; sleep 0.1; done",
        // ⚠ 명령줄의 맨 앞에 묶는다. 이 스크립트의 명령줄에도 같은 주소가 들어 있어, 묶지 않으면 자기 자신에 걸려 D-Bus 를 띄우지 않는다(2026-11-20 실물)
        `pgrep -u ${name} -f "^dbus-daemon --session" >/dev/null || { rm -f ${BUS_SOCKET}; dbus-daemon --session --fork --nopidfile --address=${DESKTOP_ENV.DBUS_SESSION_BUS_ADDRESS}; }`,
        `pgrep -u ${name} -x at-spi-bus-laun >/dev/null || ${spawn("/usr/libexec/at-spi-bus-launcher --launch-immediately")}`,
        `pgrep -u ${name} -x openbox >/dev/null || ${spawn("openbox")}`,
    ].join("\n")], { user: name, env: { HOME: SANDBOX_PATHS.home, ...DESKTOP_ENV } });
};
