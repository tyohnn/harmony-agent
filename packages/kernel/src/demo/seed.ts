import { randomUUID } from "node:crypto";

import type { Actor, ChannelScope, SpaceScope } from "@os-playground/agents";

import { hashPassword } from "../auth/password";
import { COLLEAGUE_USER, SEED_PASSWORD } from "../auth/seed";
import { kernelFor, LOCAL_OWNER, LOCAL_TENANT, LOCAL_USER, systemKernel, type KernelConfig, type KernelEnv } from "../config";
import { ensureDefaultProject } from "../default-projects";
import { writeDriveFile } from "../drive";
import { introduceMembers } from "../introductions";
import { openProject } from "../projects";
import { injectTemplate, openProjectFromTemplate } from "../template-inject";
import { saveTemplate } from "../templates";
import { addTeamMember, createTeam } from "../teams";
import { CAMPLINE, DEMO_FILES, DEMO_MESSAGES, DEMO_PEOPLE, MARKETING_TEAM } from "./campline";

/**
 * 개발 서버의 데모 데이터(2026-11-08). 로컬 조직 Playground 를 캠핑 용품 브랜드 「캠프라인」처럼 채워, 빈 화면이 아니라 실제와 비슷한 조직에서 시험하게 한다.
 *
 * | 무엇 | 얼마나 |
 * |---|---|
 * | 사람 | 시드 계정 셋에 최도윤(디자인) · 정하은(고객 경험)을 더해 Playground 에 다섯 |
 * | 마케팅 팀 | 템플릿을 넣어 세운다: 에이전트 다섯(캠페인 매니저가 팀 코디네이터) · 주간 일정 둘 · 승인 마케터 이서연 · 팀 공간의 톤 가이드와 점검표 · 소개 글. 김지수 · 최도윤도 팀원이다 |
 * | 프로젝트 | 공개 「가을 캠페인」(템플릿의 폴더와 틀) · 비공개 「차박 매트 출시」 |
 * | 다른 팀 | 공개 「고객 경험」(정하은) · 비공개 「경영」(김지수) |
 * | 드라이브 · 메모리 | 공용 공간의 회사 소개 · 제품 목록, 팀과 프로젝트의 문서, 팀 · 프로젝트의 `memory/` |
 * | 채널 | 사람이 남긴 본문 몇 줄(아무도 호출하지 않는다) |
 *
 * ⚠ **화면과 같은 커널 함수로 만든다**(템플릿 넣기 · 프로젝트 열기 · 드라이브 쓰기). 그 함수들이 지키는 판정이 그대로 걸린다. DB 를 바로 호출하는
 *    것은 계정 · 구성원(로컬 시드와 같다)과 채널 본문의 사람 말(받는 이 없이 남기는 길이 커널에 없다)뿐이다.
 * ⚠ **세션을 하나도 열지 않는다.** 모델을 호출하지 않으므로 띄우는 것만으로 토큰이 나가지 않는다. 다만 고용한 에이전트는 활성으로 서므로 실물 모드에서는 일정
 *    (월요일 9시 리서치 · 금요일 17 · 18시 보고)이 오면 깬다.
 * ⚠ **한 번만 채운다.** Playground 에 「마케팅」 팀이 있으면 아무것도 하지 않는다. 다시 채우려면 `.sessions` 를 삭제하고 띄운다.
 * ⚠ 이 함수를 호출할지는 창이 정한다(개발 서버 · 로컬 어댑터일 때만, `apps/shell/src/instrumentation.ts`).
 */
export const DEMO_TEAM_NAME = "마케팅";

export type DemoSeed = { readonly kind: "seeded"; readonly teamId: string } | { readonly kind: "skipped" } | { readonly kind: "failed"; readonly step: string };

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

const writeAll = async (scope: SpaceScope, files: ReadonlyArray<{ readonly path: string; readonly content: string }>, config: KernelConfig, now: Date): Promise<boolean> =>
{
    for (const file of files)
    {
        // ⚠ 템플릿이 먼저 쓴 프레임(캠페인 브리프)은 버전 1 이 있어 baseVersion 을 주지 않고 새 버전으로 덮는다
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
    const teams = await env.store.listTeams(LOCAL_TENANT.id);

    if (teams.some((team) => team.name === DEMO_TEAM_NAME))
    {
        return { kind: "skipped" };
    }

    await seedPeople(env, now);

    const saved = await saveTemplate(MARKETING_TEAM, {}, owner, now);

    if (saved.kind !== "saved")
    {
        return { kind: "failed", step: "template" };
    }

    const injected = await injectTemplate({
        templateId: saved.template.id,
        version: saved.template.version,
        tenantId: LOCAL_TENANT.id,
        values: { company: CAMPLINE.name, site: CAMPLINE.site, competitors: CAMPLINE.competitors },
        approvers: { marketer: COLLEAGUE_USER.id },
        by: LOCAL_USER.id,
        teamName: DEMO_TEAM_NAME,
    }, owner, now);

    if (injected.kind !== "injected")
    {
        return { kind: "failed", step: "inject" };
    }

    const teamId = injected.team.id;

    await introduceMembers(teamId, injected.introductions.map((intro) => ({
        instanceId: intro.instanceId,
        text: `안녕하세요, ${intro.role}예요.${intro.lead ? " 이 팀의 팀 코디네이터예요." : ""}\n하는 일: ${intro.line}`,
    })), owner, now);
    // ⚠ 김지수(소유자)도 팀원으로 둔다. 소유자는 팀원이 아니어도 모두 보지만, 팀원이 아니면 채널에서 말하려면 먼저 「참여하기」를 눌러야 한다
    await addTeamMember(teamId, who("owner"), owner, now);
    await addTeamMember(teamId, who("designer"), owner, now);

    const autumn = await openProjectFromTemplate(teamId, "가을 캠페인", LOCAL_USER.id, owner, now);

    if (autumn.kind !== "opened")
    {
        return { kind: "failed", step: "autumn" };
    }

    const launch = await openProject({ name: "차박 매트 출시", teamIds: [], originTeamId: teamId, visibility: "private", purpose: "12월 신제품 차박 매트의 출시 준비를 공개 전까지 이 안에서만 해요." }, owner, now);

    if (launch.kind !== "opened")
    {
        return { kind: "failed", step: "launch" };
    }

    const care = await createTeam("고객 경험", owner, now, { purpose: "주문 · 교환 · 수리 문의를 받고 자주 묻는 질문을 다듬어요.", joinCreator: false });
    const board = await createTeam("경영", owner, now, { visibility: "private", purpose: "예산 · 채용 · 거래처 계약을 정해요." });
    const careId = care?.id;

    if (careId === undefined || board === undefined)
    {
        return { kind: "failed", step: "teams" };
    }

    await addTeamMember(careId, { type: "user", userId: DEMO_PEOPLE[1]?.userId ?? LOCAL_USER.id }, owner, now);

    const places: ReadonlyArray<readonly [SpaceScope, ReadonlyArray<{ readonly path: string; readonly content: string }>]> = [
        [{ kind: "org" }, DEMO_FILES.org],
        [{ kind: "team", teamId }, DEMO_FILES.team],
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

    await say({ kind: "team", teamId }, DEMO_MESSAGES.team, owner, now);
    await say({ kind: "project", projectId: autumn.project.id }, DEMO_MESSAGES.autumn, owner, now);

    return { kind: "seeded", teamId };
};
