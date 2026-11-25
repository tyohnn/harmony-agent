import { randomUUID } from "node:crypto";

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { sharedFolder, type SpaceScope } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { ensureTenant, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { readDriveFile, writeDriveFile } from "./drive";
import { shareDriveFile } from "./drive-shares";
import { higgsPlaceOf, type HiggsReady } from "./higgs-drive";
import { inviteToProject } from "./projects";
import { driveAnswer, seatDrive, type SeatDrive } from "./seat-drive";
import { fakeHiggs } from "./testing/fake-higgs";
import { hireInLedger, projectInLedger } from "./testing/fixtures";

/**
 * 자리의 드라이브가 Higgs 에 둔 프로젝트 공간으로 올리는 턴 끝(`higgs-seat.ts`). 판정은 드라이브 쓰기 그대로이고, 공간마다 commit 하나다.
 * 시험용 Higgs 의 commit 을 세어 턴 하나가 commit 하나인지 잰다. 실물 모델은 호출하지 않는다.
 *
 * 공개 프로젝트 「Higgs 캠페인」은 로컬 소유자가 만들었고 하모니가 코디네이터다. 기획봇을 더했고 기획봇은 그 채널의 스레드에서 일한다.
 */
const base = fakeHiggs();
const tokens: Array<string> = [];
let commits = 0;
const higgs: typeof base = {
    ...base,
    open: async (input) =>
    {
        const session = await base.open(input);

        if (session !== undefined)
        {
            tokens.push(session.token);
        }

        return session;
    },
    commit: async (session, changes, message) =>
    {
        commits += 1;

        return base.commit(session, changes, message);
    },
};
const config: KernelConfig = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" }), higgs: { spaces: higgs, prefix: "seat-" } };
const maker = { type: "user_actor", userId: LOCAL_USER.id } as const;
const places = { work: "/seat/work", drive: "/seat/drive", manifest: "/seat/drive-sync.json" };
const encode = (text: string): string => Buffer.from(text).toString("base64");
const ids = { planner: "", project: "" };
let scope: SpaceScope = { kind: "org" };
let place: HiggsReady;

/** 기획봇이 그 채널의 스레드에서 연 세션 */
const threadSession = async (): Promise<string> =>
{
    const root = await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel: { kind: "project", projectId: ids.project }, author: { type: "user", userId: LOCAL_USER.id }, text: "@기획봇 정리해 줘", at: "2026-11-25T01:00:00.000Z" });
    const id = randomUUID();

    await config.store.createSession({
        id,
        tenantId: config.tenantId,
        header: { kind: "header", version: 1, prompt: "정리해 줘", model: "m", recordedAt: "2026-11-25T01:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-25T01:00:00.000Z",
        instanceId: ids.planner,
        threadId: root?.id ?? "",
        openedBy: LOCAL_USER.id,
    });

    return id;
};

const threadDrive = async (): Promise<SeatDrive> =>
{
    const drive = await seatDrive(await threadSession(), { id: ids.planner, name: "기획봇" }, places, config);

    if (drive === undefined)
    {
        throw new Error("자리의 드라이브가 서지 않았다");
    }

    return drive;
};

const main = (path: string): string | undefined => base.mainOf(place.drive).get(`/${path}`);

beforeAll(async () =>
{
    await ensureTenant(config);

    ids.planner = await hireInLedger(config, "기획봇");
    ids.project = (await projectInLedger("Higgs 캠페인", config)).id;
    scope = { kind: "project", projectId: ids.project };
    await inviteToProject(ids.project, { type: "instance", instanceId: ids.planner }, config);

    const found = await higgsPlaceOf(scope, config);

    if (found.kind !== "higgs")
    {
        throw new Error("Higgs 프로젝트가 아니다");
    }

    place = found;
    await writeDriveFile(scope, { path: "메모.md", content: "첫 메모", baseVersion: 0 }, maker, config);
});

const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

afterEach(() =>
{
    errors.mockClear();
    base.down(false);
});

describe("Higgs 공간에 턴 끝 올리기", () =>
{
    it("턴의 바뀐 파일들은 commit 하나로 들어가고 색인의 버전이 오른다", async () =>
    {
        const before = commits;
        const saved = await (await threadDrive()).save([
            { file: "project/메모.md", baseVersion: 1, size: 9, data: encode("고친 메모") },
            { file: "project/턴/새 글.md", baseVersion: 0, size: 6, data: encode("새 글") },
        ]);

        expect(commits - before).toBe(1);
        expect(saved.answer.results).toEqual([{ file: "project/메모.md", outcome: "written", version: 2 }, { file: "project/턴/새 글.md", outcome: "written", version: 1 }]);
        expect(saved.event).toMatchObject({ kind: "drive.synced", uploaded: ["project/메모.md", "project/턴/새 글.md"], copied: [], held: [] });
        expect(saved.changes?.files).toEqual([{ path: "Higgs 캠페인 공간/메모.md", added: 1, removed: 1 }, { path: "Higgs 캠페인 공간/턴/새 글.md", added: 1, removed: 0 }]);
        expect(main("메모.md")).toBe("고친 메모");
        expect((await readDriveFile(scope, "턴/새 글.md", maker, config))?.author).toMatchObject({ type: "session_actor", instanceId: ids.planner });
    });

    it("충돌한 파일만 사본이 되고 다른 파일은 들어간다", async () =>
    {
        await writeDriveFile(scope, { path: "표.md", content: "첫 표", baseVersion: 0 }, maker, config);
        await writeDriveFile(scope, { path: "표.md", content: "만든 사람이 고친 표", baseVersion: 1 }, maker, config);

        const saved = await (await threadDrive()).save([
            { file: "project/표.md", baseVersion: 1, size: 9, data: encode("기획봇의 표") },
            { file: "project/곁.md", baseVersion: 0, size: 3, data: encode("곁") },
        ]);

        expect(saved.answer.results).toEqual([{ file: "project/표.md", outcome: "copied" }, { file: "project/곁.md", outcome: "written", version: 1 }]);
        expect(saved.event?.copied).toEqual([{ file: "project/표.md", copy: "project/표 (기획봇 고침).md" }]);
        expect(main("표.md")).toBe("만든 사람이 고친 표");
        expect(main("표 (기획봇 고침).md")).toBe("기획봇의 표");
        expect(main("곁.md")).toBe("곁");
        expect((await readDriveFile(scope, "표 (기획봇 고침).md", maker, config))?.content).toBe("기획봇의 표");
    });

    it("디스크가 받은 commit 뒤에 남이 고친 파일도 사본이 되고, 그사이 다른 파일의 변경은 그대로 남는다", async () =>
    {
        await writeDriveFile(scope, { path: "나중/가.md", content: "가 1", baseVersion: 0 }, maker, config);
        await writeDriveFile(scope, { path: "나중/나.md", content: "나 1", baseVersion: 0 }, maker, config);
        await writeDriveFile(scope, { path: "나중/가.md", content: "만든 사람의 가 2", baseVersion: 1 }, maker, config);

        const saved = await (await threadDrive()).save([
            { file: "project/나중/가.md", baseVersion: 1, size: 3, data: encode("기획봇의 가") },
            { file: "project/나중/나.md", baseVersion: 1, size: 3, data: encode("기획봇의 나") },
        ]);

        expect(saved.answer.results).toEqual([{ file: "project/나중/가.md", outcome: "copied" }, { file: "project/나중/나.md", outcome: "written", version: 2 }]);
        expect(main("나중/가.md")).toBe("만든 사람의 가 2");
        expect(main("나중/나.md")).toBe("기획봇의 나");
    });

    it("MEMORY.md 는 코디네이터가 아니면, PROFILE.md 는 어느 에이전트든 commit 에서 빠지고 나머지는 들어간다", async () =>
    {
        const saved = await (await threadDrive()).save([
            { file: "project/memory/MEMORY.md", baseVersion: 0, size: 4, data: encode("인덱스") },
            { file: "project/memory/PROFILE.md", baseVersion: 0, size: 4, data: encode("프로필") },
            { file: "project/정리.md", baseVersion: 0, size: 2, data: encode("정리") },
        ]);

        expect(saved.event?.held).toEqual([{ file: "project/memory/MEMORY.md", reason: "readonly" }, { file: "project/memory/PROFILE.md", reason: "readonly" }]);
        expect(saved.event?.uploaded).toEqual(["project/정리.md"]);
        expect(main("memory/MEMORY.md")).toBeUndefined();
        expect(main("memory/PROFILE.md")).toBeUndefined();
        expect(main("정리.md")).toBe("정리");
    });

    it("디스크에서 지운 파일은 Higgs 에서 지워지지 않는다", async () =>
    {
        const saved = await (await threadDrive()).save([{ file: "project/메모.md", baseVersion: 2, size: 0 }]);

        expect(saved.event?.held).toEqual([{ file: "project/메모.md", reason: "invalid" }]);
        expect(main("메모.md")).toBe("고친 메모");
    });

    it("Higgs 가 닿지 않으면 턴은 끝나고 드라이브는 맞추지 못했다고 알린다 - 그 파일에는 답하지 않아 실행기가 다음 턴에 다시 올린다", async () =>
    {
        const emitted: Array<SessionEvent> = [];
        const drive = await threadDrive();

        base.down(true);

        const answer = await driveAnswer({ emit: (event) => emitted.push(event) }, drive, { type: "drive.changed", files: [{ file: "project/닿지 않음.md", baseVersion: 0, size: 1, data: encode("x") }] });

        expect(answer).toEqual({ type: "drive.saved", results: [] });
        expect(emitted).toMatchObject([{ kind: "drive.synced", uploaded: [], held: [{ file: "project/닿지 않음.md", reason: "unreachable" }] }]);
        expect(errors).toHaveBeenCalled();
    });

    it("Higgs 토큰은 이벤트 · 명세 · 서버 기록 · 녹화에 없다", async () =>
    {
        const logged: Array<string> = [];
        const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation((...args: Array<unknown>) =>
        {
            logged.push(args.map((arg) => (arg instanceof Error ? `${arg.message} ${arg.stack ?? ""}` : JSON.stringify(arg) ?? String(arg))).join(" "));
        }));
        const emitted: Array<SessionEvent> = [];

        try
        {
            await writeDriveFile(scope, { path: "토큰/표.md", content: "첫", baseVersion: 0 }, maker, config);
            await writeDriveFile(scope, { path: "토큰/표.md", content: "만든 사람", baseVersion: 1 }, maker, config);

            const drive = await threadDrive();
            const pulled = await drive.pull([]);

            await driveAnswer({ emit: (event) => emitted.push(event) }, drive, { type: "drive.changed", files: [
                { file: "project/토큰/표.md", baseVersion: 1, size: 3, data: encode("기획봇") },
                { file: "project/토큰/새.md", baseVersion: 0, size: 1, data: encode("x") },
            ] });

            base.down(true);
            await driveAnswer({ emit: (event) => emitted.push(event) }, await threadDrive(), { type: "drive.changed", files: [{ file: "project/토큰/끊김.md", baseVersion: 0, size: 1, data: encode("x") }] });
            base.down(false);

            const id = (await config.store.getSpace(config.tenantId, scope))?.id ?? "";
            const rows = await Promise.all((await config.store.listDriveFiles(config.tenantId, id)).map((entry) => config.store.driveFileVersions(config.tenantId, id, entry.path)));
            const seen = [JSON.stringify(emitted), JSON.stringify(drive.spec), drive.guide, JSON.stringify(pulled), logged.join("\n"), JSON.stringify(rows), JSON.stringify(config)].join("\n");

            expect(tokens.length).toBeGreaterThan(0);
            expect(emitted.map((event) => event.kind)).toEqual(["drive.synced", "files.changed", "drive.synced"]);
            expect(logged.length).toBeGreaterThan(0);

            for (const token of tokens)
            {
                expect(seen).not.toContain(token);
            }
        }
        finally
        {
            spies.forEach((spy) => spy.mockRestore());
        }
    });

    it("링크 파일은 드라이브 쓰기처럼 정준 꼴로 바꿔 Higgs 에 넣는다 - 디스크의 남는 칸은 싣지 않는다", async () =>
    {
        const raw = JSON.stringify({ url: "https://example.com/autumn", title: "가을", extra: "남는 칸" });
        const saved = await (await threadDrive()).save([{ file: "project/링크/가을.link", baseVersion: 0, size: raw.length, data: encode(raw) }]);

        expect(saved.answer.results).toEqual([{ file: "project/링크/가을.link", outcome: "written", version: 1 }]);
        expect(main("링크/가을.link")).toBe(`${JSON.stringify({ url: "https://example.com/autumn", title: "가을" }, null, 2)}\n`);
    });
});

describe("Higgs 공간에서 턴 앞에 받기", () =>
{
    it("받기 전에 색인을 맞춰 다른 곳에서 Higgs 에 쓴 파일도 받는다", async () =>
    {
        const session = await base.open({ drive: place.drive, access: "read_write", author: { actor: "system" } });

        if (session === undefined)
        {
            throw new Error("세션이 열리지 않았다");
        }

        await base.commit(session, [await base.put(session, "/밖에서/쓴 글.md", new TextEncoder().encode("밖에서 쓴 글"))], "밖에서");

        const pulled = await (await threadDrive()).pull([]);
        const put = pulled.put.find((each) => each.file === "project/밖에서/쓴 글.md");

        expect(put?.version).toBe(1);
        expect(put === undefined || !("data" in put.source) ? undefined : Buffer.from(put.source.data, "base64").toString()).toBe("밖에서 쓴 글");
    });
});

describe("공유받은 Higgs 공간의 파일", () =>
{
    /** 기획봇이 구성원이 아닌 Higgs 프로젝트를 세워 그 파일 하나를 캠페인 공간에 공유한다 */
    const sharedFile = async (name: string, path: string, access: "view" | "edit"): Promise<{ readonly owner: SpaceScope; readonly drive: string }> =>
    {
        const project = await projectInLedger(name, config);
        const owner: SpaceScope = { kind: "project", projectId: project.id };
        const found = await higgsPlaceOf(owner, config);

        await writeDriveFile(owner, { path, content: "주인의 첫 글", baseVersion: 0 }, maker, config);
        expect(await shareDriveFile(owner, path, scope, access, maker, config)).toMatchObject({ kind: "shared" });

        return { owner, drive: found.kind === "higgs" ? found.drive : "" };
    };

    it("INV-AGENT-01 고치기로 공유받은 Higgs 공간의 파일은 공유받은 쪽이 고치면 commit 으로 들어간다", async () =>
    {
        const { owner, drive } = await sharedFile("공유하는 곳", "공유/표.md", "edit");
        const by = { type: "session_actor", sessionId: await threadSession() } as const;

        expect(await writeDriveFile(owner, { path: "공유/표.md", content: "기획봇이 고친 표", baseVersion: 1 }, by, config)).toMatchObject({ kind: "written", version: { version: 2 } });
        expect(base.mainOf(drive).get("/공유/표.md")).toBe("기획봇이 고친 표");

        const file = `${sharedFolder(owner)}/공유/표.md`;
        const saved = await (await threadDrive()).save([{ file, baseVersion: 2, size: 9, data: encode("턴 끝에 고친 표") }]);

        expect(saved.answer.results).toEqual([{ file, outcome: "written", version: 3 }]);
        expect(base.mainOf(drive).get("/공유/표.md")).toBe("턴 끝에 고친 표");
    });

    it("INV-AGENT-01 보기로 공유받은 Higgs 공간의 파일은 공유받은 쪽이 고쳐도 들어가지 않는다", async () =>
    {
        const { owner, drive } = await sharedFile("보기만 공유하는 곳", "공유/글.md", "view");
        const by = { type: "session_actor", sessionId: await threadSession() } as const;
        const file = `${sharedFolder(owner)}/공유/글.md`;

        expect(await writeDriveFile(owner, { path: "공유/글.md", content: "기획봇", baseVersion: 1 }, by, config)).toEqual({ kind: "denied" });

        const saved = await (await threadDrive()).save([{ file, baseVersion: 1, size: 3, data: encode("기획봇") }]);

        expect(saved.event?.held).toEqual([{ file, reason: "readonly" }]);
        expect(base.mainOf(drive).get("/공유/글.md")).toBe("주인의 첫 글");
    });

    it("INV-AGENT-01 고치기로 공유받은 쪽이 고친 파일이 그사이 바뀌었으면 주인 공간에 사본을 만들지 않는다 - 새 파일은 주인 공간에 쓸 수 있는 이만 만든다", async () =>
    {
        const { owner, drive } = await sharedFile("사본을 막는 곳", "공유/안.md", "edit");
        const file = `${sharedFolder(owner)}/공유/안.md`;

        await writeDriveFile(owner, { path: "공유/안.md", content: "주인이 고친 안", baseVersion: 1 }, maker, config);

        const saved = await (await threadDrive()).save([{ file, baseVersion: 1, size: 3, data: encode("기획봇의 안") }]);

        expect(saved.event?.held).toEqual([{ file, reason: "conflict" }]);
        expect([...base.mainOf(drive).keys()]).toEqual(["/공유/안.md"]);
        expect(base.mainOf(drive).get("/공유/안.md")).toBe("주인이 고친 안");
    });
});
