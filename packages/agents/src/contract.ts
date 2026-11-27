import { describe, expect, it } from "vitest";

import type { RecordingEntry, RecordingHeader } from "@os-playground/session";

import { agendaContract } from "./contract-agenda";
import { appAccessContract } from "./contract-app-access";
import { appCredentialContract } from "./contract-app-credentials";
import { appInstallationContract } from "./contract-app-installations";
import { orgAppContract } from "./contract-org-apps";
import { orgSkillContract } from "./contract-org-skills";
import { captureContract } from "./contract-captures";
import { systemTurnContract } from "./contract-system-turns";
import { transcriptContract } from "./contract-transcripts";
import { driveDownloadContract } from "./contract-drive-downloads";
import { linkPreferenceContract } from "./contract-link-preferences";
import { skillListingContract } from "./contract-skill-listings";
import { agentListingContract } from "./contract-agent-listings";
import { agentMarketContract } from "./contract-agent-market";
import { skillUsageContract } from "./contract-skill-usage";
import { widgetCommentContract } from "./contract-widget-comments";
import { widgetShareContract } from "./contract-widget-shares";
import { toolPermissionContract } from "./contract-tool-permissions";
import { browserContract } from "./contract-browser";
import { permissionRuleContract } from "./contract-permission-rules";
import { toggleContract } from "./contract-toggles";
import { byteSweepContract } from "./contract-byte-sweep";
import { githubInstallationContract } from "./contract-github";
import { appEvalContract } from "./contract-app-evals";
import { appStoreContract } from "./contract-app-store";
import { connectorConnectionContract } from "./contract-connector-connections";
import { marketplaceContract } from "./contract-marketplace";
import { channelContract } from "./contract-channels";
import { deploymentContract } from "./contract-deployments";
import { driveContract } from "./contract-drive";
import { memorySpaceContract } from "./contract-memory-spaces";
import { driveShareContract } from "./contract-drive-shares";
import { environmentContract } from "./contract-environments";
import { defaultProjectContract } from "./contract-default-projects";
import { managedAgentContract } from "./contract-managed-agents";
import { upkeepContract } from "./contract-upkeep";
import type { UpkeepStore } from "./store-upkeep";
import { coordinatorIn, makerIn } from "./contract-fixtures";
import { identityContract } from "./contract-identity";
import { membershipContract } from "./contract-membership";
import { projectTriggerContract } from "./contract-project-triggers";
import { projectContract } from "./contract-projects";
import { taskContract } from "./contract-task";
import { tenantLogContract } from "./contract-tenant-log";
import { workflowAppEventContract } from "./contract-workflow-app-events";
import { workflowTriggerContract } from "./contract-workflow-triggers";
import { workflowWaitContract } from "./contract-workflow-waits";
import { workflowContract } from "./contract-workflows";
import { blankConfig } from "./definition";
import type { NewSession, Store } from "./store";

export { coordinatorIn, projectIn } from "./contract-fixtures";

/**
 * DB 의 계약. 메모리 · 파일 · Postgres 구현이 같은 테스트 한 벌을 지난다. **테스트 이름이 DB 의 규칙이다.**
 *
 * ⚠ 구현마다 빈 DB 를 새로 만들어 넘긴다(`make`). 번호는 테스트마다 새로 지어 서로 섞이지 않게 한다.
 * ⚠ 표의 묶음이 늘면 묶음마다 `contract-<묶음>.ts` 로 나누고, 이 함수가 그 묶음을 같은 이름 아래에서 호출한다. 묶음의 목록은 위의 import 다.
 *    묶음이 함께 쓰는 값은 `contract-fixtures.ts` 에 두고, 바이트 저장소의 계약(`contract-bytes.ts`)은 DB 가 아니라 따로 지난다.
 */
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

const id = (): string => crypto.randomUUID();

const header = (prompt: string): RecordingHeader => ({ kind: "header", version: 1, prompt, model: "claude-opus-5-5", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0.3.318", mode: "replay" });

const session = (tenantId: string, prompt: string, at: string, extra: Partial<NewSession> = {}): NewSession =>
    ({ id: id(), tenantId, header: header(prompt), createdAt: at, ...extra });

const entry = (at: number, text: string): RecordingEntry => ({ kind: "event", at, event: { kind: "user.said", text } });

export const storeContract = (name: string, make: () => Promise<Store & UpkeepStore>): void =>
{
    describe(`DB 계약 · ${name}`, () =>
    {
        const ready = async (): Promise<Store & UpkeepStore> =>
        {
            const store = await make();

            await store.ensureTenant({ id: A, name: "가" });
            await store.ensureTenant({ id: B, name: "나" });

            return store;
        };

        it("연 세션은 그 테넌트에서만 읽히고, 다른 테넌트에는 없는 것으로 답한다", async () =>
        {
            const store = await ready();
            const opened = await store.createSession(session(A, "README 고쳐 줘", "2026-11-04T01:00:00.000Z"));

            expect(await store.getSession(A, opened.id)).toMatchObject({ id: opened.id, archived: false, pinned: false, header: { prompt: "README 고쳐 줘" } });
            expect(await store.getSession(B, opened.id)).toBeUndefined();
            expect((await store.listSessions(B)).map((row) => row.id)).not.toContain(opened.id);
        });

        it("세션의 머리는 받은 그대로 돌려준다. 코디네이터의 채널 세션이면 머리의 채널과 날짜가 읽기와 목록에 함께 실린다", async () =>
        {
            const store = await ready();
            const marked = { ...header("근거 자료가 필요해요"), channel: { key: "team:t1", day: "2026-11-05" } };
            const opened = await store.createSession({ ...session(A, "근거 자료가 필요해요", "2026-11-04T01:30:00.000Z"), header: marked });

            expect((await store.getSession(A, opened.id))?.header).toEqual(marked);
            expect((await store.listSessions(A)).find((row) => row.id === opened.id)?.header).toEqual(marked);
        });

        it("목록은 최근에 바뀐 것이 앞이고, 보관한 세션은 보관 목록에만 서며, 프로젝트와 인스턴스로 좁힐 수 있다", async () =>
        {
            const store = await ready();
            const projectId = (await store.createProject(A, { createdBy: await makerIn(store, A), id: id(), name: "묶음", createdAt: "2026-11-04T00:00:00.000Z", pinned: false, coordinator: await coordinatorIn(store, A) }))?.id ?? "";
            const agent = await store.createAgent(A, { id: id(), config: blankConfig("비서"), now: "2026-11-04T00:00:00.000Z" });
            const memory = await store.createMemoryStore(A, { id: id(), name: "비서", createdAt: "2026-11-04T00:00:00.000Z" });
            const instanceId = (await store.hire(A, { id: id(), agentId: agent.id, name: "비서", home: "/homes/0", memoryStoreId: memory.id, hiredAt: "2026-11-04T00:00:00.000Z" }))?.id;
            const older = await store.createSession(session(A, "먼저", "2026-11-04T01:00:00.000Z", { projectId }));
            const newer = await store.createSession(session(A, "나중", "2026-11-04T02:00:00.000Z", { ...(instanceId === undefined ? {} : { instanceId }), agentId: agent.id, agentVersion: 1 }));
            const archived = await store.createSession(session(A, "보관", "2026-11-04T03:00:00.000Z"));

            await store.updateSession(A, archived.id, { archived: true }, "2026-11-04T03:30:00.000Z");

            const ids = (await store.listSessions(A)).map((row) => row.id);

            expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
            expect(ids).not.toContain(archived.id);
            expect((await store.listSessions(A, { archived: true })).map((row) => row.id)).toEqual([archived.id]);
            expect((await store.listSessions(A, { projectId })).map((row) => row.id)).toEqual([older.id]);
            expect((await store.listSessions(A, instanceId === undefined ? {} : { instanceId })).map((row) => row.id)).toEqual([newer.id]);
            expect(newer).toMatchObject({ agentId: agent.id, agentVersion: 1 });
        });

        it("꼬리표를 고치면 바뀐 시각도 바뀌고, 다른 테넌트의 세션은 고치지도 삭제하지도 못한다", async () =>
        {
            const store = await ready();
            const opened = await store.createSession(session(A, "이름", "2026-11-04T01:00:00.000Z"));

            expect(await store.updateSession(A, opened.id, { title: "README 손보기", pinned: true }, "2026-11-04T05:00:00.000Z"))
                .toMatchObject({ title: "README 손보기", pinned: true, updatedAt: "2026-11-04T05:00:00.000Z" });
            expect(await store.updateSession(B, opened.id, { title: "남의 것" }, "2026-11-04T06:00:00.000Z")).toBeUndefined();
            expect(await store.deleteSession(B, opened.id)).toBe(false);
            expect((await store.getSession(A, opened.id))?.title).toBe("README 손보기");
        });

        it("이벤트는 덧붙인 차례대로 읽히고, 턴을 주면 그 뒤만 읽히며, 덧붙이면 세션의 바뀐 시각이 함께 바뀐다", async () =>
        {
            const store = await ready();
            const opened = await store.createSession(session(A, "턴", "2026-11-04T01:00:00.000Z"));

            await store.appendEvent(opened.id, entry(1, "하나"), "2026-11-04T01:00:01.000Z");
            await store.appendEvent(opened.id, entry(2, "둘"), "2026-11-04T01:00:02.000Z");
            await store.appendEvent(opened.id, { kind: "event", at: 3, event: { kind: "context.measured", tokens: 10 }, raw: { type: "stream_event" } }, "2026-11-04T01:00:03.000Z");

            expect(await store.readEvents(opened.id)).toEqual([entry(1, "하나"), entry(2, "둘"), { kind: "event", at: 3, event: { kind: "context.measured", tokens: 10 }, raw: { type: "stream_event" } }]);
            expect(await store.readEvents(opened.id, 1)).toEqual([entry(2, "둘"), { kind: "event", at: 3, event: { kind: "context.measured", tokens: 10 }, raw: { type: "stream_event" } }]);
            expect(await store.readEvents(opened.id, 3)).toEqual([]);
            expect((await store.getSession(A, opened.id))?.updatedAt).toBe("2026-11-04T01:00:03.000Z");
        });

        it("세션을 삭제하면 그 이벤트도 함께 삭제된다", async () =>
        {
            const store = await ready();
            const opened = await store.createSession(session(A, "삭제할 것", "2026-11-04T01:00:00.000Z"));

            await store.appendEvent(opened.id, entry(1, "하나"), "2026-11-04T01:00:01.000Z");

            expect(await store.deleteSession(A, opened.id)).toBe(true);
            expect(await store.getSession(A, opened.id)).toBeUndefined();
            expect(await store.readEvents(opened.id)).toEqual([]);
        });

        it("프로젝트에 한 말은 차례대로 쌓이고, 다른 테넌트에서는 그 프로젝트가 없다", async () =>
        {
            const store = await ready();
            const created = await store.createProject(A, { createdBy: await makerIn(store, A), id: id(), name: "할일 앱", createdAt: "2026-11-04T01:00:00.000Z", pinned: true, coordinator: await coordinatorIn(store, A) });
            const project = { id: created?.id ?? "" };
            const first = { text: "README 고쳐 줘", threadId: id(), at: "2026-11-04T01:01:00.000Z" };
            const second = { text: "remove 더해 줘", threadId: id(), at: "2026-11-04T01:02:00.000Z" };

            await store.addProjectMessage(A, project.id, first);
            await store.addProjectMessage(A, project.id, second);

            expect((await store.getProject(A, project.id))?.messages).toEqual([first, second]);
            expect(await store.updateProject(A, project.id, { name: "할일", pinned: false })).toMatchObject({ name: "할일", pinned: false });
            expect(await store.getProject(B, project.id)).toBeUndefined();
            expect(await store.addProjectMessage(B, project.id, first)).toBeUndefined();
            expect((await store.listProjects(B)).map((row) => row.id)).not.toContain(project.id);
        });

        it("정의를 만들면 버전 1 이고, 바꾸면 버전이 하나씩 오르며, 지난 버전은 그대로 남는다", async () =>
        {
            const store = await ready();
            const created = await store.createAgent(A, { id: id(), config: blankConfig("리뷰어"), now: "2026-11-04T01:00:00.000Z" });
            const changed = await store.updateAgent(A, created.id, { ...blankConfig("리뷰어"), system: "꼼꼼히 봐요." }, "2026-11-04T02:00:00.000Z");

            expect(created.version).toBe(1);
            expect(changed).toMatchObject({ version: 2, config: { system: "꼼꼼히 봐요." }, updatedAt: "2026-11-04T02:00:00.000Z" });
            expect((await store.getAgentVersion(A, created.id, 1))?.config.system).toBeUndefined();
            expect((await store.listAgentVersions(A, created.id)).map((version) => version.version)).toEqual([1, 2]);
            expect(await store.getAgent(B, created.id)).toBeUndefined();
        });

        it("바뀐 것이 없는 고침은 지금 버전을 그대로 돌려주고, 버전이 어긋난 고침은 같은 설정이어도 거절한다", async () =>
        {
            const store = await ready();
            const created = await store.createAgent(A, { id: id(), config: blankConfig("작성자"), now: "2026-11-04T01:00:00.000Z" });

            expect(await store.updateAgent(A, created.id, blankConfig("작성자"), "2026-11-04T02:00:00.000Z")).toMatchObject({ version: 1 });
            expect(await store.updateAgent(A, created.id, blankConfig("작성자"), "2026-11-04T02:00:00.000Z", 3)).toBe("conflict");
            expect(await store.updateAgent(B, created.id, blankConfig("남의 것"), "2026-11-04T02:00:00.000Z")).toBeUndefined();
        });

        it("두 조직: DefinitionStore.archiveAgent 는 남의 조직 정의를 보관하지 못하고, 보관한 정의는 목록에 보관됨으로 남으며 버전의 내력과 처음 보관한 시각이 그대로다", async () =>
        {
            const store = await ready();
            const created = await store.createAgent(A, { id: id(), config: blankConfig("옛 비서"), now: "2026-11-04T01:00:00.000Z" });

            expect(created.archived).toBe(false);
            expect(await store.archiveAgent(B, created.id, "2026-11-04T02:00:00.000Z")).toBeUndefined();
            expect(await store.getAgent(A, created.id)).toMatchObject({ archived: false });
            expect(await store.archiveAgent(A, created.id, "2026-11-04T02:00:00.000Z")).toMatchObject({ archived: true, updatedAt: "2026-11-04T02:00:00.000Z" });
            expect(await store.archiveAgent(A, created.id, "2026-11-04T03:00:00.000Z")).toMatchObject({ archived: true, updatedAt: "2026-11-04T02:00:00.000Z" });
            expect((await store.listAgents(A)).find((row) => row.id === created.id)).toMatchObject({ archived: true });
            expect((await store.listAgentVersions(A, created.id)).map((version) => version.version)).toEqual([1]);
            expect(await store.archiveAgent(A, id(), "2026-11-04T02:00:00.000Z")).toBeUndefined();
        });

        it("같은 정의로 둘을 고용하면 메모리 저장소가 따로 서고, 없는 정의나 남의 정의로는 고용하지 못한다", async () =>
        {
            const store = await ready();
            const agent = await store.createAgent(A, { id: id(), config: blankConfig("비서"), now: "2026-11-04T01:00:00.000Z" });
            const storeOf = async (name: string): Promise<string> => (await store.createMemoryStore(A, { id: id(), name, createdAt: "2026-11-04T01:00:00.000Z" })).id;
            const first = await store.hire(A, { id: id(), agentId: agent.id, name: "비서 하나", home: "/homes/1", memoryStoreId: await storeOf("비서-하나"), hiredAt: "2026-11-04T01:00:00.000Z" });
            const second = await store.hire(A, { id: id(), agentId: agent.id, name: "비서 둘", home: "/homes/2", memoryStoreId: await storeOf("비서-둘"), hiredAt: "2026-11-04T01:00:00.000Z" });

            expect(first?.memoryStoreId).not.toBe(second?.memoryStoreId);
            expect((await store.listAgentInstances(A, agent.id)).map((instance) => instance.name).sort()).toEqual(["비서 둘", "비서 하나"]);
            expect(await store.hire(B, { id: id(), agentId: agent.id, name: "남의 비서", home: "/homes/3", memoryStoreId: await storeOf("남"), hiredAt: "2026-11-04T01:00:00.000Z" })).toBeUndefined();
            expect(await store.getAgentInstance(B, first?.id ?? "")).toBeUndefined();
        });

        it("고용한 에이전트는 고정한 버전 · 초기 메시지 · 예산을 그대로 돌려주고, 적지 않은 칸은 비워 둔다", async () =>
        {
            const store = await ready();
            const agent = await store.createAgent(A, { id: id(), config: blankConfig("정리"), now: "2026-11-04T01:00:00.000Z" });
            const memory = async (name: string): Promise<string> => (await store.createMemoryStore(A, { id: id(), name, createdAt: "2026-11-04T01:00:00.000Z" })).id;
            const full = await store.hire(A, {
                id: id(), agentId: agent.id, name: "매일 정리", home: "/homes/9", memoryStoreId: await memory("매일"), hiredAt: "2026-11-04T01:00:00.000Z",
                agentVersion: 1, initialMessage: "오늘의 할 일을 정리해 줘", budgetUsd: 2.5,
            });
            const bare = await store.hire(A, { id: id(), agentId: agent.id, name: "손으로", home: "/homes/10", memoryStoreId: await memory("손"), hiredAt: "2026-11-04T01:00:00.000Z" });

            expect(await store.getAgentInstance(A, full?.id ?? "")).toMatchObject({ agentVersion: 1, initialMessage: "오늘의 할 일을 정리해 줘", budgetUsd: 2.5 });
            expect(Object.keys(await store.getAgentInstance(A, bare?.id ?? "") ?? {}).filter((key) => ["agentVersion", "initialMessage", "budgetUsd"].includes(key))).toEqual([]);
        });

        it("메모리를 쓰고 고치고 삭제할 때마다 버전이 쌓이고, 바뀐 것이 없는 쓰기는 버전을 쌓지 않으며, 삭제한 메모리는 목록에서 빠진다", async () =>
        {
            const store = await ready();
            const memory = await store.createMemoryStore(A, { id: id(), name: "비서", createdAt: "2026-11-04T01:00:00.000Z" });
            const actor = { type: "session_actor", sessionId: id() } as const;
            const write = (content: string | null, now: string) => store.writeMemory(A, memory.id, { id: id(), path: "notes/user.md", content, actor, now });

            expect(await write("첫 메모", "2026-11-04T01:00:00.000Z")).toMatchObject({ operation: "created", content: "첫 메모" });
            expect(await write("첫 메모", "2026-11-04T01:01:00.000Z")).toBeUndefined();
            expect(await write("고친 메모", "2026-11-04T01:02:00.000Z")).toMatchObject({ operation: "modified" });
            expect(await store.listMemories(A, memory.id)).toEqual([{ storeId: memory.id, scope: "org", path: "notes/user.md", content: "고친 메모", updatedAt: "2026-11-04T01:02:00.000Z" }]);
            expect(await write(null, "2026-11-04T01:03:00.000Z")).toMatchObject({ operation: "deleted", content: null });
            expect(await store.listMemories(A, memory.id)).toEqual([]);
            expect((await store.memoryVersions(A, memory.id, "notes/user.md")).map((version) => version.operation)).toEqual(["created", "modified", "deleted"]);
        });

        it("기억은 범위마다 따로 쌓인다. 같은 경로도 범위가 다르면 다른 기억이고, 범위를 주지 않은 기억은 조직 공개다(12b)", async () =>
        {
            const store = await ready();
            const memory = await store.createMemoryStore(A, { id: id(), name: "카피", createdAt: "2026-11-05T01:00:00.000Z" });
            const actor = { type: "session_actor", sessionId: id() } as const;
            const secret = `team:${id()}`;
            const person = `person:${id()}`;
            const write = (content: string, scope?: string) =>
                store.writeMemory(A, memory.id, { id: id(), path: "MEMORY.md", content, actor, now: "2026-11-05T01:00:00.000Z", ...(scope === undefined ? {} : { scope }) });

            expect(await write("공개 기억")).toMatchObject({ scope: "org", operation: "created" });
            expect(await write("기밀 기억", secret)).toMatchObject({ scope: secret, operation: "created" });
            expect(await write("민지의 기억", person)).toMatchObject({ scope: person, operation: "created" });
            expect(await write("공개 기억", "org")).toBeUndefined();

            expect((await store.listMemories(A, memory.id, "org")).map((row) => row.content)).toEqual(["공개 기억"]);
            expect((await store.listMemories(A, memory.id, secret)).map((row) => row.content)).toEqual(["기밀 기억"]);
            expect((await store.listMemories(A, memory.id)).map((row) => row.scope)).toEqual(["org", person, secret].sort());
            expect((await store.memoryVersions(A, memory.id, "MEMORY.md", secret)).map((version) => version.content)).toEqual(["기밀 기억"]);
            expect(await store.memoryVersions(A, memory.id, "MEMORY.md")).toHaveLength(3);
        });

        it("한 저장소의 메모리는 다른 저장소와 다른 테넌트에서 보이지 않는다", async () =>
        {
            const store = await ready();
            const mine = await store.createMemoryStore(A, { id: id(), name: "하나", createdAt: "2026-11-04T01:00:00.000Z" });
            const other = await store.createMemoryStore(A, { id: id(), name: "둘", createdAt: "2026-11-04T01:00:00.000Z" });

            await store.writeMemory(A, mine.id, { id: id(), path: "a.md", content: "하나의 기억", actor: { type: "user_actor", userId: "u" }, now: "2026-11-04T01:00:00.000Z" });

            expect(await store.listMemories(A, other.id)).toEqual([]);
            expect(await store.listMemories(B, mine.id)).toEqual([]);
            expect(await store.getMemoryStore(B, mine.id)).toBeUndefined();
            expect(await store.writeMemory(B, mine.id, { id: id(), path: "a.md", content: "덮어쓰기", actor: { type: "user_actor", userId: "u" }, now: "2026-11-04T01:00:00.000Z" })).toBeUndefined();
        });

        projectContract(ready, A, B);
        defaultProjectContract(ready, A, B);
        upkeepContract(ready, A, B);
        managedAgentContract(ready, A, B);
        projectTriggerContract(ready, A, B);
        workflowContract(ready, A, B);
        workflowWaitContract(ready, A, B);
        workflowTriggerContract(ready, A, B);
        workflowAppEventContract(ready, A, B);
        driveContract(ready, A, B);
        memorySpaceContract(ready, A, B);
        driveShareContract(ready, A, B);
        deploymentContract(ready, A, B);
        agentListingContract(ready, A, B);
        agentMarketContract(ready, A, B);
        channelContract(ready, A, B);
        appAccessContract(ready, A, B);
        appCredentialContract(ready, A, B);
        appInstallationContract(ready, A, B);
        linkPreferenceContract(ready, A, B);
        widgetCommentContract(ready, A, B);
        skillUsageContract(ready, A, B);
        skillListingContract(ready, A, B);
        widgetShareContract(ready, A, B);
        toolPermissionContract(ready, A, B);
        browserContract(ready, A, B);
        permissionRuleContract(ready, A, B);
        tenantLogContract(ready, A, B);
        toggleContract(ready, A, B);
        byteSweepContract(ready, A, B);
        githubInstallationContract(ready, A, B);
        orgSkillContract(ready, A, B);
        orgAppContract(ready, A, B);
        driveDownloadContract(ready, A, B);
        captureContract(ready, A, B);
        transcriptContract(ready, A, B);
        systemTurnContract(ready, A, B);
        marketplaceContract(ready);
        connectorConnectionContract(ready);
        appStoreContract(make);
        appEvalContract(make);
        environmentContract(ready, A, B);
        identityContract(ready, A, B);
        membershipContract(ready, A, B);
        agendaContract(ready, A, B);
        taskContract(ready, A, B);
    });
};
