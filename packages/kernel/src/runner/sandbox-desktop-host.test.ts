import { describe, expect, it } from "vitest";

import { fakeSandboxes, optionsWith } from "../testing/fake-sandbox";
import { GATE_PORT, viewerHash } from "./browser-gate";
import { sandboxName } from "./sandbox";
import { GATE_VERSION_FILE, VIEWERS_FILE } from "./sandbox-browser";
import { DESKTOP_NOT_READY_REASON, DESKTOP_OLD_SANDBOX_REASON, DESKTOP_OPEN_FAILED_REASON, sandboxDesktopHost } from "./sandbox-desktop-host";
import { DESKTOP_STAMP } from "./sandbox-desktop";
import { SANDBOX_PATHS } from "./sandbox-port";

/**
 * 자리의 데스크톱 화면 열기(2026-11-23). 가짜 샌드박스로 잰다. 데스크톱은 턴이 깔아 두므로 여기서는 깔린 자리를 디스크의 표지로 흉내 낸다.
 */
const seat = { key: "d1/project:p1" };
const name = sandboxName("os-test", seat.key);
const viewer = { hash: viewerHash("데스크톱-키"), expiresAt: 10_000, control: false };

const installed = (fake: ReturnType<typeof fakeSandboxes>, extra: ReadonlyArray<[string, string]> = []): void =>
{
    fake.disks.set(name, new Map<string, string>([[`${SANDBOX_PATHS.desktop}/version`, DESKTOP_STAMP], [`${SANDBOX_PATHS.runner}/version`, "묶음-1"], ...extra]));
};

const gateListening = (fake: ReturnType<typeof fakeSandboxes>, listening: () => boolean): void =>
{
    fake.answer = (cmd, args) => (cmd === "bash" && args.join(" ") === `-c exec 3<>/dev/tcp/127.0.0.1/${GATE_PORT}` ? { exitCode: listening() ? 0 : 1 } : undefined);
};

describe("자리의 데스크톱 화면", () =>
{
    it("샌드박스 어댑터는 문지기를 띄우고 보기 목록에 키의 해시를 적은 뒤 문지기 포트의 주소를 돌려준다", async () =>
    {
        const fake = fakeSandboxes();

        installed(fake);
        gateListening(fake, () => fake.spawned.length > 0);

        const opened = await sandboxDesktopHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });
        const viewers = fake.disks.get(name)?.get(VIEWERS_FILE) ?? "";

        expect(opened).toEqual({ kind: "ready", url: "wss://gate-abc.vercel.run" });
        expect(JSON.parse(viewers)).toEqual({ viewers: [{ ...viewer, target: "desktop" }] });
        expect(viewers).not.toContain("데스크톱-키");
        expect(fake.spawned.map((process) => process.user)).toEqual([undefined]);
        expect(fake.disks.get(name)?.get(GATE_VERSION_FILE)).toBe("묶음-1");
    });

    it("데스크톱을 깔지 못한 자리는 unavailable 이고, 화면을 여는 쪽은 깔지도 정책을 넓히지도 않는다", async () =>
    {
        const fake = fakeSandboxes();

        const opened = await sandboxDesktopHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        expect(opened).toEqual({ kind: "unavailable", reason: DESKTOP_NOT_READY_REASON });
        expect(fake.runs.filter((run) => run.cmd === "apt-get")).toEqual([]);
        expect(fake.policies).toEqual([]);
    });

    it("포트 없이 세운 옛 자리는 unavailable 이다", async () =>
    {
        const fake = fakeSandboxes();

        fake.domain = undefined;

        expect(await sandboxDesktopHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 })).toEqual({ kind: "unavailable", reason: DESKTOP_OLD_SANDBOX_REASON });
    });

    it("문지기가 옛 묶음으로 떠 있으면 내리고 지금 묶음으로 다시 띄운다 — 옛 문지기는 데스크톱을 모른다", async () =>
    {
        const fake = fakeSandboxes();

        installed(fake, [[GATE_VERSION_FILE, "묶음-0"]]);
        gateListening(fake, () => true);
        await sandboxDesktopHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 });

        const killed = fake.steps.findIndex((step) => step.includes('pkill -f "^node .*runner.mjs browser-gate"'));

        expect(killed).toBeGreaterThanOrEqual(0);
        expect(fake.spawned).toHaveLength(1);
        expect(fake.disks.get(name)?.get(GATE_VERSION_FILE)).toBe("묶음-1");

        // 같은 묶음으로 떠 있으면 그대로 둔다
        await sandboxDesktopHost(optionsWith(fake)).open(seat, { viewer, now: 2_000 });

        expect(fake.spawned).toHaveLength(1);
    });

    it("옛 문지기가 내려가지 않으면 표지를 새것으로 적지 않고 실패로 답한다 — 데스크톱을 모르는 문지기가 남은 채로 키를 받지 않게", async () =>
    {
        const fake = fakeSandboxes();

        installed(fake, [[GATE_VERSION_FILE, "묶음-0"]]);
        fake.answer = (cmd, args) =>
        {
            const script = args.join(" ");

            if (cmd === "bash" && script === `-c exec 3<>/dev/tcp/127.0.0.1/${GATE_PORT}`)
            {
                return { exitCode: 0 };
            }

            return cmd === "bash" && script.includes("pkill -f") ? { exitCode: 1 } : undefined;
        };

        expect(await sandboxDesktopHost(optionsWith(fake)).open(seat, { viewer, now: 1_000 })).toEqual({ kind: "failed", reason: DESKTOP_OPEN_FAILED_REASON });
        expect(fake.spawned).toEqual([]);
        expect(fake.disks.get(name)?.get(GATE_VERSION_FILE)).toBe("묶음-0");
    });
});
