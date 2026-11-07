import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore, skillObjectKey } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { listApps } from "./apps";
import { attach } from "./attach";
import { seatLoad } from "./attach-seat";
import { ensureTenant, localConfig, type KernelConfig } from "./config";
import { addOrgSkillVersion, createOrgSkill } from "./org-skills";
import { hireInLedger } from "./testing/fixtures";

/**
 * 세션이 싣는 것을 붙이기로 정하는 길(2026-11-06). 배포가 있는 세션은 붙은 것만 싣고, 배포 없는 세션은 지금처럼 설치한 앱을 모두 싣는다.
 */
const SKILL = (name: string, body = "본문"): string => `---\nname: ${name}\ndescription: 한국어 커밋 메시지를 쓴다\n---\n${body}`;
let root = "";
let me: KernelConfig;
let agentId = "";
let otherId = "";

const install = (id: string): Promise<unknown> =>
    me.store.saveAppInstallation(me.tenantId, { manifest: { id, name: id, server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, now: "2026-11-06T00:00:00.000Z" });

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-attach-seat-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(async () =>
{
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    await ensureTenant(me);
    agentId = await hireInLedger(me, "카피");
    otherId = await hireInLedger(me, "그림");
    await install("notion");
    await install("slack");
});

describe("세션이 싣는 앱", () =>
{
    it("배포가 있는 세션은 그 배포에 붙은 앱만 싣는다. 붙이지 않은 앱은 싣지 않는다", async () =>
    {
        await attach({ kind: "agent", instanceId: agentId }, { kind: "app", appId: "notion" }, me);

        const mine = await seatLoad("s1", agentId, await listApps(me), me);
        const other = await seatLoad("s2", otherId, await listApps(me), me);

        expect(mine.apps.map((app) => app.id)).toEqual(["notion"]);
        expect(other.apps).toEqual([]);
    });

    it("배포 없는 세션은 설치한 앱을 모두 싣고 독립 스킬은 싣지 않는다", async () =>
    {
        const load = await seatLoad("s3", undefined, await listApps(me), me);

        expect(load.apps.map((app) => app.id).sort()).toEqual(["notion", "slack"]);
        expect(load.skills).toEqual({ plugins: [], names: [] });
    });
});

describe("세션이 싣는 독립 스킬", () =>
{
    const created = async (): Promise<string> =>
    {
        const result = await createOrgSkill("korean-commit", SKILL("korean-commit"), me);

        return result.ok ? result.value.skill.id : "";
    };

    it("배포에 붙은 스킬의 지금 판을 플러그인으로 싣고 이름은 org:<이름> 이다", async () =>
    {
        const id = await created();

        await attach({ kind: "agent", instanceId: agentId }, { kind: "skill", skillId: id }, me);

        const load = await seatLoad("s4", agentId, await listApps(me), me);

        expect(load.skills.names).toEqual(["org:korean-commit"]);
        expect(load.skills.plugins).toHaveLength(1);
        expect(readFileSync(join(load.skills.plugins[0]?.path ?? "", "skills", "korean-commit", "SKILL.md"), "utf8")).toBe(SKILL("korean-commit"));
    });

    it("판의 폴더를 하위 폴더까지 그대로 싣는다", async () =>
    {
        const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
        const result = await createOrgSkill("folder-skill", [{ path: "SKILL.md", bytes: encode(SKILL("folder-skill")) }, { path: "scripts/deep/run.sh", bytes: encode("echo 안녕") }], me);
        const id = result.ok ? result.value.skill.id : "";

        await attach({ kind: "agent", instanceId: agentId }, { kind: "skill", skillId: id }, me);

        const load = await seatLoad("s4b", agentId, await listApps(me), me);

        expect(readFileSync(join(load.skills.plugins[0]?.path ?? "", "skills", "folder-skill", "scripts", "deep", "run.sh"), "utf8")).toBe("echo 안녕");
    });

    it("판의 파일을 읽지 못하면 그 스킬만 빼고 싣고, 바이트가 돌아오면 다음 차례에 싣는다", async () =>
    {
        const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
        const result = await createOrgSkill("lost-skill", [{ path: "SKILL.md", bytes: encode(SKILL("lost-skill")) }, { path: "run.sh", bytes: encode("echo 잃은 판") }], me);
        const id = result.ok ? result.value.skill.id : "";
        const script = result.ok ? result.value.versions[0]?.files.find((file) => file.path === "run.sh") : undefined;
        const key = skillObjectKey(me.tenantId, script?.sha256 ?? "");

        await attach({ kind: "agent", instanceId: agentId }, { kind: "skill", skillId: id }, me);
        await me.bytes.remove(key);

        expect((await seatLoad("s4c", agentId, await listApps(me), me)).skills).toEqual({ plugins: [], names: [] });

        await me.bytes.put(key, encode("echo 잃은 판"), "text/plain");

        expect((await seatLoad("s4d", agentId, await listApps(me), me)).skills.names).toEqual(["org:lost-skill"]);
    });

    it("제안만 있는 새 판은 싣지 않고 승인한 판을 싣는다", async () =>
    {
        const id = await created();

        await attach({ kind: "agent", instanceId: agentId }, { kind: "skill", skillId: id }, me);
        await addOrgSkillVersion(id, SKILL("korean-commit", "제안한 본문"), me, { type: "instance", instanceId: agentId });

        const load = await seatLoad("s5", agentId, await listApps(me), me);

        expect(readFileSync(join(load.skills.plugins[0]?.path ?? "", "skills", "korean-commit", "SKILL.md"), "utf8")).toContain("본문");
        expect(readFileSync(join(load.skills.plugins[0]?.path ?? "", "skills", "korean-commit", "SKILL.md"), "utf8")).not.toContain("제안한");
    });

    it("보관한 스킬은 붙어 있어도 싣지 않는다", async () =>
    {
        const id = await created();

        await attach({ kind: "agent", instanceId: agentId }, { kind: "skill", skillId: id }, me);
        await me.store.archiveSkill(me.tenantId, id);

        expect((await seatLoad("s7", agentId, await listApps(me), me)).skills.names).toEqual([]);
    });

    it("붙지 않은 스킬은 싣지 않는다", async () =>
    {
        await created();

        const load = await seatLoad("s6", agentId, await listApps(me), me);

        expect(load.skills.plugins).toEqual([]);
    });
});
