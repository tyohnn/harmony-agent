import { GATE_PORT } from "./browser-gate";
import type { DesktopEndpoint, DesktopHost, DesktopViewer, RunnerSeat } from "./host";
import { openRequest, sandboxName, type SandboxHostOptions } from "./sandbox";
import { allowViewer, ensureGate, seatTurns, streamUrlOf } from "./sandbox-browser";
import { desktopInstalled, startDesktop } from "./sandbox-desktop";

/**
 * 자리의 데스크톱 화면을 여는 샌드박스 쪽(2026-11-23). 실행기와 같은 샌드박스를 켜고, 데스크톱(VNC 포함)을 띄운 뒤 보기 목록에 그 사람의 키(해시 · 만료 ·
 * 조작할 수 있는지)를 적고 문지기 포트의 주소를 돌려준다. 문지기는 브라우저와 같다(`browser-gate.ts`).
 *
 * ⚠ **여기서는 깔지 않는다.** 데스크톱은 턴이 실행기와 같은 설치의 잠금 안에서 깐다(`sandbox.ts`). 아직 깔리지 않은 자리는 `unavailable` 이다.
 *    화면을 여는 사람이 정책을 넓혀 설치를 시작하지 않게 한다.
 * ⚠ 브라우저와 같은 줄(`seatTurns`)에 선다. 보기 목록 · 문지기를 함께 쓴다.
 * ⚠ 오류의 글은 창에 싣지 않는다. 명령의 stderr 는 샌드박스 안에서 온다.
 */
export const DESKTOP_NOT_READY_REASON = "아직 이 컴퓨터에 데스크톱이 없어요. 에이전트가 일을 한 번 하면 생겨요.";

export const DESKTOP_OLD_SANDBOX_REASON = "이 세션의 컴퓨터에서는 화면을 볼 수 없어요. 화면 보기가 생기기 전에 세운 컴퓨터예요.";

export const DESKTOP_OPEN_FAILED_REASON = "데스크톱을 켜지 못했어요. 잠시 뒤 다시 연결해 주세요.";

export const sandboxDesktopHost = (options: SandboxHostOptions): DesktopHost => ({
    open: (seat: RunnerSeat, request: { readonly viewer: DesktopViewer; readonly now: number }): Promise<DesktopEndpoint> =>
    {
        const name = sandboxName(options.prefix, seat.key);

        return seatTurns(name, () => openDesktop(options, seat, request, name));
    },
});

const openDesktop = async (options: SandboxHostOptions, seat: RunnerSeat, request: { readonly viewer: DesktopViewer; readonly now: number }, name: string): Promise<DesktopEndpoint> =>
{
    try
    {
        const machine = await options.api.open(openRequest(name, seat));
        const domain = machine.domain(GATE_PORT);

        if (domain === undefined)
        {
            return { kind: "unavailable", reason: DESKTOP_OLD_SANDBOX_REASON };
        }

        if (!await desktopInstalled(machine))
        {
            return { kind: "unavailable", reason: DESKTOP_NOT_READY_REASON };
        }

        if (!await startDesktop(machine))
        {
            return { kind: "failed", reason: DESKTOP_OPEN_FAILED_REASON };
        }

        await allowViewer(machine, { hash: request.viewer.hash, expiresAt: request.viewer.expiresAt, target: "desktop", control: request.viewer.control }, request.now);
        await ensureGate(machine);

        return { kind: "ready", url: streamUrlOf(domain) };
    }
    catch (error)
    {
        console.error(`[kernel] 자리의 데스크톱을 켜지 못했어요(${name})`, error);

        return { kind: "failed", reason: DESKTOP_OPEN_FAILED_REASON };
    }
};
