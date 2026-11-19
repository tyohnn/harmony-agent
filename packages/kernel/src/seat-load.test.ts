import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore, skillObjectKey } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { listApps } from "./apps";
import { seatLoad, withMovedSkills } from "./seat-load";
import { ensureTenant, localConfig, LOCAL_USER, type KernelConfig } from "./config";
import { addOrgSkillVersion, createOrgSkill } from "./org-skills";
import { hireInLedger } from "./testing/fixtures";

/**
 * 세션이 싣는 앱과 독립 스킬(2026-11-11, 세 층 가운데 켜기). 배포된 에이전트의 세션은 붙이기와 상관없이 조직이 설치한 것을 모두 싣고, 배포된 에이전트 없는 세션은 설치한 앱을 모두 싣는다.
 * 자리(DM · 채널)에서 끈 것을 빼는 길은 `toggles.test.ts` 가 잰다.
 */
const SKILL = (name: string, body = "본문"): string => `---\nname: ${name}\ndescription: 한국어 커밋 메시지를 쓴다\n---\n${body}`;
let root = "";
let me: KernelConfig;
let agentId = "";

/** 배포된 에이전트의 세션. 에이전트 정의는 스킬을 적지 않았다 */
const agent = (): { readonly id: string; readonly definitionSkills: ReadonlyArray<never> } => ({ id: agentId, definitionSkills: [] });

const install = (id: string): Promise<unknown> =>
    me.store.saveAppInstallation(me.tenantId, LOCAL_USER.id, { manifest: { id, name: id, server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, now: "2026-11-06T00:00:00.000Z" });

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-seat-load-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(async () =>
{
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    await ensureTenant(me);
    agentId = await hireInLedger(me, "카피");
    await install("notion");
    await install("slack");
});

describe("세션이 싣는 앱", () =>
{
    it("배포의 세션은 붙이지 않아도 조직이 설치한 앱을 모두 싣는다. 자리가 없는 세션은 끈 목록이 없다", async () =>
    {
        const load = await seatLoad("s1", agent(), await listApps(me), me);

        expect(load.apps.map((app) => app.id).sort()).toEqual(["notion", "slack"]);
        expect(load.off).toBeUndefined();
    });

    it("배포 없는 세션은 설치한 앱을 모두 싣고 독립 스킬은 싣지 않는다", async () =>
    {
        const load = await seatLoad("s3", undefined, await listApps(me), me);

        expect(load.apps.map((app) => app.id).sort()).toEqual(["notion", "slack"]);
        expect(load.skills).toEqual({ plugins: [], names: [] });
    });
});

describe("세션이 싣는 조직 앱의 스킬", () =>
{
    const created = async (): Promise<string> =>
    {
        const result = await createOrgSkill("korean-commit", SKILL("korean-commit"), me);

        return result.ok ? result.value.skill.id : "";
    };

    it("조직 앱의 스킬은 붙이지 않아도 앱마다 플러그인 하나로 실려 세션에 <앱 번호>:<이름> 으로 보인다 — 다른 앱의 스킬과 같은 이름 꼴이다", async () =>
    {
        await created();

        const load = await seatLoad("s4", agent(), await listApps(me), me);

        expect(load.skills.names).toEqual(["korean-commit:korean-commit"]);
        expect(load.skills.plugins).toHaveLength(1);
        expect(JSON.parse(readFileSync(join(load.skills.plugins[0]?.path ?? "", ".claude-plugin", "plugin.json"), "utf8"))).toMatchObject({ name: "korean-commit" });
        expect(readFileSync(join(load.skills.plugins[0]?.path ?? "", "skills", "korean-commit", "SKILL.md"), "utf8")).toBe(SKILL("korean-commit"));
    });

    it("버전의 폴더를 하위 폴더까지 그대로 싣는다", async () =>
    {
        const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
        const result = await createOrgSkill("folder-skill", [{ path: "SKILL.md", bytes: encode(SKILL("folder-skill")) }, { path: "scripts/deep/run.sh", bytes: encode("echo 안녕") }], me);
        const id = result.ok ? result.value.skill.id : "";


        const load = await seatLoad("s4b", agent(), await listApps(me), me);

        expect(readFileSync(join(load.skills.plugins[0]?.path ?? "", "skills", "folder-skill", "scripts", "deep", "run.sh"), "utf8")).toBe("echo 안녕");
    });

    it("버전의 파일을 읽지 못하면 그 스킬만 빼고 싣고, 바이트가 돌아오면 다음 턴에 싣는다", async () =>
    {
        const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
        const result = await createOrgSkill("lost-skill", [{ path: "SKILL.md", bytes: encode(SKILL("lost-skill")) }, { path: "run.sh", bytes: encode("echo 잃은 버전") }], me);
        const id = result.ok ? result.value.skill.id : "";
        const script = result.ok ? result.value.versions[0]?.files.find((file) => file.path === "run.sh") : undefined;
        const key = skillObjectKey(me.tenantId, script?.sha256 ?? "");

        await me.bytes.remove(key);

        expect((await seatLoad("s4c", agent(), await listApps(me), me)).skills).toEqual({ plugins: [], names: [] });

        await me.bytes.put(key, encode("echo 잃은 버전"), "text/plain");

        expect((await seatLoad("s4d", agent(), await listApps(me), me)).skills.names).toEqual(["lost-skill:lost-skill"]);
    });

    it("제안만 있는 새 버전은 싣지 않고 승인한 버전을 싣는다", async () =>
    {
        const id = await created();

        await addOrgSkillVersion(id, SKILL("korean-commit", "제안한 본문"), me, { type: "instance", instanceId: agentId });

        const load = await seatLoad("s5", agent(), await listApps(me), me);

        expect(readFileSync(join(load.skills.plugins[0]?.path ?? "", "skills", "korean-commit", "SKILL.md"), "utf8")).toContain("본문");
        expect(readFileSync(join(load.skills.plugins[0]?.path ?? "", "skills", "korean-commit", "SKILL.md"), "utf8")).not.toContain("제안한");
    });

    it("한 조직 앱에 든 스킬 둘은 플러그인 하나로 실리고, 다른 조직 앱의 스킬은 따로 실린다", async () =>
    {
        const first = await createOrgSkill("brief-one", SKILL("brief-one"), me);
        const appId = first.ok ? first.value.skill.appId : "";

        await createOrgSkill("brief-two", SKILL("brief-two"), me, new Date(), appId);
        await createOrgSkill("other-skill", SKILL("other-skill"), me);

        const load = await seatLoad("s4e", agent(), await listApps(me), me);

        expect(load.skills.names).toEqual(["brief-one:brief-one", "brief-one:brief-two", "other-skill:other-skill"]);
        expect(load.skills.plugins).toHaveLength(2);
    });

    it("정의에 org:<이름> 으로 적힌 스킬은 옮긴 조직 앱의 <앱 번호>:<이름> 으로 읽는다 — 이미 배포한 에이전트가 옮긴 뒤에도 같은 스킬을 싣는다", async () =>
    {
        await created();

        expect(await withMovedSkills([{ type: "custom", skill_id: "org:korean-commit" }, { type: "custom", skill_id: "org:gone" }, { type: "anthropic", skill_id: "pdf" }], me)).toEqual([
            { type: "custom", skill_id: "korean-commit:korean-commit" },
            { type: "custom", skill_id: "org:gone" },
            { type: "anthropic", skill_id: "pdf" },
        ]);
    });

    it("보관한 스킬은 싣지 않는다", async () =>
    {
        const id = await created();

        await me.store.archiveSkill(me.tenantId, id);

        expect((await seatLoad("s7", agent(), await listApps(me), me)).skills.names).toEqual([]);
    });
});
