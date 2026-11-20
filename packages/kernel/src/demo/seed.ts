import { randomUUID } from "node:crypto";

import type { Actor, ChannelScope, SpaceScope } from "@os-playground/agents";

import { hashPassword } from "../auth/password";
import { COLLEAGUE_USER, SEED_PASSWORD } from "../auth/seed";
import { kernelFor, LOCAL_OWNER, LOCAL_TENANT, LOCAL_USER, systemKernel, type KernelConfig, type KernelEnv } from "../config";
import { ensureDefaultProject } from "../default-projects";
import { writeDriveFile } from "../drive";
import { createAgent, hire } from "../instances";
import { inviteToProject, openProject } from "../projects";
import { DEMO_FILES, DEMO_MESSAGES, DEMO_PEOPLE, MARKETING_AGENTS } from "./campline";

/**
 * 개발 서버의 데모 데이터(2026-11-08, 2026-11-20 에 프로젝트로 다시 짰다). 로컬 조직 Playground 를 캠핑 용품 브랜드 「캠프라인」처럼 채워, 빈 화면이 아니라
 * 실제와 비슷한 조직에서 시험하게 한다.
 *
 * | 무엇 | 얼마나 |
 * |---|---|
 * | 사람 | 시드 계정 셋에 최도윤(디자인) · 정하은(고객 경험)을 더해 Playground 에 다섯. 사람마다 기본 프로젝트가 선다 |
 * | 고용한 에이전트 | 마케팅의 다섯(캠페인 매니저 · 시장 리서처 · 카피라이터 · 콘텐츠 디자이너 · 성과 분석가) |
 * | 프로젝트 | 공개 「가을 캠페인」(다섯을 더한다) · 비공개 「차박 매트 출시」. 코디네이터는 늘 하모니다 |
 * | 드라이브 · 메모리 | 공용 공간의 회사 소개 · 제품 목록, 프로젝트의 문서와 `memory/` |
 * | 채널 | 가을 캠페인에 사람이 남긴 본문 한 줄(아무도 호출하지 않는다) |
 *
 * ⚠ **화면과 같은 커널 함수로 만든다**(에이전트 고용하기 · 프로젝트 열기 · 에이전트 더하기 · 드라이브 쓰기). 그 함수들이 지키는 판정이 그대로 걸린다. DB 를 바로
 *    호출하는 것은 계정 · 구성원(로컬 시드와 같다)과 채널 본문의 사람 말(받는 이 없이 남기는 길이 커널에 없다)뿐이다.
 * ⚠ **세션을 하나도 열지 않는다.** 모델을 호출하지 않으므로 띄우는 것만으로 토큰이 나가지 않는다.
 * ⚠ **한 번만 채운다.** Playground 에 「가을 캠페인」이 있으면 아무것도 하지 않는다. 다시 채우려면 `.sessions` 를 삭제하고 띄운다.
 * ⚠ 팀 템플릿으로 세우던 「마케팅」 팀과 「고객 경험」 · 「경영」 팀은 팀과 함께 걷었다(2026-11-20).
 * ⚠ 이 함수를 호출할지는 창이 정한다(개발 서버 · 로컬 어댑터일 때만, `apps/shell/src/instrumentation.ts`).
 */
export const DEMO_PROJECT_NAME = "가을 캠페인";

export type DemoSeed = { readonly kind: "seeded"; readonly projectId: string } | { readonly kind: "skipped" } | { readonly kind: "failed"; readonly step: string };

const iso = (now: Date): string => now.toISOString();

const who = (key: "owner" | "colleague" | "designer"): Actor =>
    ({ type: "user", userId: key === "owner" ? LOCAL_USER.id : key === "colleague" ? COLLEAGUE_USER.id : DEMO_PEOPLE[0]?.userId ?? LOCAL_USER.id });

/** 더한 사람을 Playground 의 구성원과 로컬 계정으로 세운다. 있던 계정은 덮지 않는다 */
const seedPeople = async (env: KernelEnv, now: Date): Promise<void> =>
{
    for (const person of DEMO_PEOPLE)
    {
        await env.store.ensureMember(LOCAL_TENANT.id, { userId: person.userId, role: "member", name: person.name }, iso(now));
        await ensureDefaultProject(systemKernel(LOCAL_TENANT.id, "script", env), person.userId, now);

        if (await env.store.findLocalAccount(person.email) === undefined)
        {
            await env.store.ensureLocalAccount({ userId: person.userId, email: person.email, name: person.name, passwordHash: await hashPassword(SEED_PASSWORD), createdAt: iso(now) });
        }
    }
};

/** 마케팅의 다섯을 고용하고 고용한 에이전트의 번호를 차례대로 돌려준다. 하나라도 못 세우면 `undefined` 다 */
const hireMarketing = async (config: KernelConfig, now: Date): Promise<ReadonlyArray<string> | undefined> =>
{
    const hired: Array<string> = [];

    for (const { config: draft, budgetUsd } of MARKETING_AGENTS)
    {
        const agent = await createAgent(draft, config, now);
        const deployment = await hire(agent.id, { name: draft.name, ...(budgetUsd === undefined ? {} : { budgetUsd }) }, config, now);

        if (deployment === undefined)
        {
            return undefined;
        }

        hired.push(deployment.id);
    }

    return hired;
};

const writeAll = async (scope: SpaceScope, files: ReadonlyArray<{ readonly path: string; readonly content: string }>, config: KernelConfig, now: Date): Promise<boolean> =>
{
    for (const file of files)
    {
        const written = await writeDriveFile(scope, { path: file.path, content: file.content }, { type: "user_actor", userId: LOCAL_USER.id }, config, now);

        if (written?.kind !== "written")
        {
            return false;
        }
    }

    return true;
};

const say = async (channel: ChannelScope, lines: ReadonlyArray<{ readonly by: "owner" | "colleague" | "designer"; readonly text: string }>, config: KernelConfig, now: Date): Promise<void> =>
{
    for (const [index, line] of lines.entries())
    {
        await config.store.addChannelMessage(config.tenantId, { id: randomUUID(), channel, author: who(line.by), text: line.text, at: new Date(now.getTime() + (index + 1) * 60_000).toISOString() });
    }
};

/** 데모 데이터를 채운다. 이미 채웠으면 `skipped`, 어느 걸음에서 막히면 그 걸음의 이름과 함께 `failed` 다(앞에서 만든 것은 남는다) */
export const seedDemo = async (env: KernelEnv, now: Date = new Date()): Promise<DemoSeed> =>
{
    const owner = kernelFor(LOCAL_TENANT.id, LOCAL_OWNER, env);
    const projects = await env.store.listProjects(LOCAL_TENANT.id);

    if (projects.some((project) => project.name === DEMO_PROJECT_NAME && project.isDefault !== true))
    {
        return { kind: "skipped" };
    }

    await seedPeople(env, now);

    const marketing = await hireMarketing(owner, now);

    if (marketing === undefined)
    {
        return { kind: "failed", step: "agents" };
    }

    const autumn = await openProject({ name: DEMO_PROJECT_NAME, teamIds: [], visibility: "public", purpose: "캠프라인의 가을 시즌 캠페인을 기획하고 카피 · 이미지 · 성과 보고까지 마쳐요." }, owner, now);

    if (autumn.kind !== "opened")
    {
        return { kind: "failed", step: "autumn" };
    }

    for (const instanceId of marketing)
    {
        if (typeof await inviteToProject(autumn.project.id, { type: "instance", instanceId }, owner, now) !== "object")
        {
            return { kind: "failed", step: "invite" };
        }
    }

    const launch = await openProject({ name: "차박 매트 출시", teamIds: [], visibility: "private", purpose: "12월 신제품 차박 매트의 출시 준비를 공개 전까지 이 안에서만 해요." }, owner, now);

    if (launch.kind !== "opened")
    {
        return { kind: "failed", step: "launch" };
    }

    const places: ReadonlyArray<readonly [SpaceScope, ReadonlyArray<{ readonly path: string; readonly content: string }>]> = [
        [{ kind: "org" }, DEMO_FILES.org],
        [{ kind: "project", projectId: autumn.project.id }, DEMO_FILES.autumn],
        [{ kind: "project", projectId: launch.project.id }, DEMO_FILES.launch],
    ];

    // ⚠ 차례로 쓴다. 파일 DB 는 한 파일에 덮어 적으므로 한꺼번에 쓰면 버전이 엇갈릴 수 있다
    for (const [scope, list] of places)
    {
        if (!await writeAll(scope, list, owner, now))
        {
            return { kind: "failed", step: "drive" };
        }
    }

    await say({ kind: "project", projectId: autumn.project.id }, DEMO_MESSAGES.autumn, owner, now);

    return { kind: "seeded", projectId: autumn.project.id };
};
