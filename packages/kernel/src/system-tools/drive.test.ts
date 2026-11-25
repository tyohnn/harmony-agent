import { beforeAll, describe, expect, it } from "vitest";

import { localConfig, type KernelConfig } from "../config";
import { fakeHiggs } from "../testing/fake-higgs";
import { hireInLedger, ledProjectInLedger, sessionInLedger } from "../testing/fixtures";
import { DRIVE_TOOLS } from "./drive";
import type { SystemTool, ToolCaller, ToolOutcome } from "./registry";

/**
 * 드라이브의 시스템 도구 넷(`drive.list` · `drive.read` · `drive.write` · `drive.history`). 처리기는 서버의 드라이브 API 를 세션의
 * 자격으로 호출하고, 판정의 결과(없음 · 거절 · 어긋남 · 쓸 수 없음)를 모델이 읽을 한국어로 옮긴다.
 *
 * 가을 캠페인: 팀장 에이전트(코디네이터) · 카피 에이전트. 조사 에이전트는 프로젝트 밖이다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });

const cast = { lead: "", copy: "", research: "" };
const spaces = { project: "" };

const tool = (name: string): SystemTool =>
{
    const found = DRIVE_TOOLS.find((candidate) => candidate.name === name);

    if (found === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return found;
};

/** 그 고용한 에이전트가 새로 연 세션으로 호출한다 */
const as = async (instanceId: string): Promise<ToolCaller> => ({ sessionId: await sessionInLedger(config, instanceId), instanceId });

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> => tool(name).call(input, caller, config);

beforeAll(async () =>
{
    cast.lead = await hireInLedger(config, "마케팅 팀장");
    cast.copy = await hireInLedger(config, "카피");
    cast.research = await hireInLedger(config, "조사");

    spaces.project = `project:${await ledProjectInLedger(config, "가을 캠페인", { coordinator: cast.lead, invitees: [cast.copy] })}`;
});

describe("드라이브의 시스템 도구", () =>
{
    it("DB 에는 목록 · 읽기 · 쓰기 · 내력의 넷이 서고, 쓰기만 세션의 권한 방식을 따른다", () =>
    {
        expect(DRIVE_TOOLS.map((each) => [each.name, each.readOnly, each.access])).toEqual([
            ["drive.list", true, "deployment"],
            ["drive.read", true, "deployment"],
            ["drive.write", false, "deployment"],
            ["drive.history", true, "deployment"],
        ]);
    });

    it("공간을 주지 않고 목록을 호출하면 그 고용한 에이전트가 읽을 수 있는 공간의 번호 · 이름 · 쓸 수 있는지를 받는다", async () =>
    {
        expect(await call("drive.list", {}, await as(cast.copy))).toEqual({
            ok: true,
            data: {
                spaces: [
                    { space: "org", name: "공용", writable: false },
                    { space: spaces.project, name: "가을 캠페인", writable: true },
                ],
            },
        });
    });

    it("쓰면 새 버전이 서고 같은 경로에 다시 쓰면 버전이 오르며, 읽기 · 내력 · 목록이 그 버전을 본다. 버전에는 쓴 세션과 고용한 에이전트가 남는다", async () =>
    {
        const copy = await as(cast.copy);

        expect(await call("drive.write", { space: spaces.project, path: "drafts/카피.md", content: "가을엔 산책", baseVersion: 0 }, copy)).toEqual({
            ok: true,
            data: { space: spaces.project, path: "drafts/카피.md", version: 1, operation: "created" },
        });
        expect(await call("drive.write", { space: spaces.project, path: "drafts/카피.md", content: "가을엔 산책을", baseVersion: 1 }, copy)).toMatchObject({ ok: true, data: { version: 2, operation: "modified" } });
        expect(await call("drive.read", { space: spaces.project, path: "drafts/카피.md" }, await as(cast.lead))).toMatchObject({ ok: true, data: { content: "가을엔 산책을", version: 2 } });
        expect(await call("drive.history", { space: spaces.project, path: "drafts/카피.md" }, copy)).toMatchObject({
            ok: true,
            data: {
                versions: [
                    { version: 1, operation: "created", author: { type: "session_actor", sessionId: copy.sessionId, instanceId: cast.copy } },
                    { version: 2, operation: "modified", author: { type: "session_actor", sessionId: copy.sessionId, instanceId: cast.copy } },
                ],
            },
        });
        expect(await call("drive.list", { space: spaces.project }, copy)).toMatchObject({ ok: true, data: { files: [{ path: "drafts/카피.md", version: 2 }] } });
    });

    it("같은 내용을 다시 쓰면 버전을 쌓지 않고 바뀐 것이 없다고 답한다", async () =>
    {
        const copy = await as(cast.copy);

        await call("drive.write", { space: spaces.project, path: "same.md", content: "그대로" }, copy);

        expect(await call("drive.write", { space: spaces.project, path: "same.md", content: "그대로" }, copy)).toEqual({ ok: true, data: { space: spaces.project, path: "same.md", unchanged: true } });
    });

    it("읽지 못하는 공간은 없는 것으로 답한다. 참여하지 않은 프로젝트는 쓰기도 거절이 아니라 찾지 못했다고 알린다", async () =>
    {
        const research = await as(cast.research);
        const missing = { ok: false, message: expect.stringContaining("찾지 못했어요") };

        expect(await call("drive.list", { space: spaces.project }, research)).toEqual(missing);
        expect(await call("drive.read", { space: spaces.project, path: "drafts/카피.md" }, research)).toEqual(missing);
        expect(await call("drive.history", { space: spaces.project, path: "drafts/카피.md" }, research)).toEqual(missing);
        expect(await call("drive.write", { space: spaces.project, path: "끼어들기.md", content: "?" }, research)).toEqual(missing);
    });

    it("읽기만 하는 공간에 쓰면 거절하고 그 이유를 알린다. 에이전트에게 공용 공간이 그렇고, 참여한 에이전트는 그 프로젝트 공간에 쓴다", async () =>
    {
        const copy = await as(cast.copy);
        const denied = { ok: false, message: expect.stringContaining("쓸 수 없어요") };

        expect(await call("drive.write", { space: "org", path: "notice.md", content: "모두 보세요" }, copy)).toEqual(denied);
        expect(await call("drive.write", { space: spaces.project, path: "결과/조사.md", content: "근거 셋" }, copy)).toMatchObject({ ok: true, data: { version: 1 } });
        expect(await call("drive.write", { space: spaces.project, path: "guide.md", content: "톤은 다정하게" }, await as(cast.lead))).toMatchObject({ ok: true, data: { version: 1 } });
    });

    it("기준 버전이 어긋나면 남이 고친 파일을 덮지 않고, 다시 읽고 그 버전으로 쓰라고 알린다", async () =>
    {
        const lead = await as(cast.lead);

        await call("drive.write", { space: spaces.project, path: "brief.md", content: "첫 버전", baseVersion: 0 }, lead);

        expect(await call("drive.write", { space: spaces.project, path: "brief.md", content: "남의 버전", baseVersion: 0 }, await as(cast.copy))).toEqual({ ok: false, message: expect.stringContaining("baseVersion") });
        expect(await call("drive.read", { space: spaces.project, path: "brief.md" }, lead)).toMatchObject({ ok: true, data: { content: "첫 버전", version: 1 } });
    });

    it("공간 밖으로 나가는 경로는 버전을 쌓지 않고 거절한다", async () =>
    {
        const copy = await as(cast.copy);

        expect(await call("drive.write", { space: spaces.project, path: "../escape.md", content: "밖으로" }, copy)).toEqual({ ok: false, message: expect.stringContaining("쓸 수 없는 경로") });
        expect(await call("drive.history", { space: spaces.project, path: "../escape.md" }, copy)).toEqual({ ok: true, data: { space: spaces.project, path: "../escape.md", versions: [] } });
    });

    it("공간 번호의 꼴이 틀리거나 경로가 비면 처리기를 호출하기 전에 막는다", async () =>
    {
        const copy = await as(cast.copy);
        const rejected = { ok: false, message: expect.stringContaining("입력이 맞지 않아요") };

        expect(await call("drive.list", { space: "galaxy" }, copy)).toEqual(rejected);
        expect(await call("drive.read", { space: "project:", path: "a.md" }, copy)).toEqual(rejected);
        // ⚠ 팀 공간은 2026-11-20 에 걷어 그 번호의 꼴도 받지 않는다
        expect(await call("drive.read", { space: "team:마케팅", path: "a.md" }, copy)).toEqual(rejected);
        expect(await call("drive.read", { space: spaces.project, path: "" }, copy)).toEqual(rejected);
        expect(await call("drive.write", { space: spaces.project, path: "a.md" }, copy)).toEqual(rejected);
    });

    it("파일이 있는 Higgs 에 닿지 않으면 쓰지 않고, 쓴 것이 없으니 잠시 뒤 다시 쓰라고 알린다", async () =>
    {
        const higgs = fakeHiggs();
        const withHiggs: KernelConfig = { ...config, higgs: { spaces: higgs, prefix: "test-" } };
        const project = `project:${await ledProjectInLedger(withHiggs, "Higgs 캠페인", { coordinator: cast.lead, invitees: [cast.copy] })}`;
        const copy = await as(cast.copy);

        higgs.down(true);

        try
        {
            expect(await tool("drive.write").call({ space: project, path: "카피.md", content: "가을", baseVersion: 0 }, copy, withHiggs)).toEqual({ ok: false, message: expect.stringContaining("드라이브에 연결하지 못해") });
        }
        finally
        {
            higgs.down(false);
        }

        expect(await tool("drive.history").call({ space: project, path: "카피.md" }, copy, withHiggs)).toMatchObject({ ok: true, data: { versions: [] } });
    });
});
