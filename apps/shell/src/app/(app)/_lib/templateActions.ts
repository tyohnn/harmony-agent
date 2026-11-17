"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import type { Template } from "@os-playground/agents";

import { POST as injectPost } from "@/app/api/templates/[id]/inject/route";
import { POST as planPost } from "@/app/api/templates/[id]/plan/route";
import { PATCH as templatePatch } from "@/app/api/templates/[id]/route";
import { POST as templatesPost } from "@/app/api/templates/route";
import { POST as teamProjectsPost } from "@/app/api/teams/[id]/template/projects/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { checkedOf, Injected, PlanView, Saved, type Checked, type InjectDraft, type SavedTemplate } from "@/lib/templatesApi";

import { callRoute, readRoute, type RouteHandler } from "./route";

/**
 * 템플릿의 바꾸기(Server Action, 2026-11-12). 상세의 저장 · 복제, 넣기 마법사의 계획 보기 · 넣기, 팀 정보 다이얼로그의 「이 팀으로 템플릿 만들기」 ·
 * 「템플릿으로 프로젝트 만들기」가 `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다. 관문 · 몸의 검증 · 422 의 고칠 곳 · 409 의 판정이 창구와 한 길이다.
 * ⚠ 422 의 `issues` 는 화면이 칸 아래에 적으므로 `readRoute` 가 아니라 답을 그대로 받아 `checkedOf` 로 읽는다.
 * ⚠ 저장만 끝나면 `refresh()` 로 서버가 상세를 다시 그린다(409 도 그사이 바뀐 버전을 다시 읽어야 맞다). 복제 · 넣기 · 팀으로 만들기는 다른 화면으로 옮겨 가므로 다시 그리지 않는다.
 */
const failed = (error: unknown): Checked<never> =>
{
    console.error("[shell] 템플릿 창구를 서버에서 호출하다가 멈췄어요", error);

    return { ok: false, status: 500, error: "잠시 뒤 다시 해 주세요.", issues: [] };
};

const checkedCall = async <A, I, P>(schema: Schema.Codec<A, I>, handler: RouteHandler<P>, path: string, method: string, params: P, body: unknown): Promise<Checked<A>> =>
{
    try
    {
        const response = await callRoute(handler, path, { method, params, body });

        return checkedOf(schema, response.status, await response.json().catch(() => null));
    }
    catch (error)
    {
        return failed(error);
    }
};

/** 새 버전으로 저장한다. 기준 버전이 지금과 다르면 409 다 */
export async function saveTemplateAction(id: string, content: Template, version: number): Promise<Checked<SavedTemplate>>
{
    const checked = await checkedCall(Saved, templatePatch, paths.templateApi(id), "PATCH", { id }, { content, version });

    refresh();

    return checked;
}

/** 내용을 그대로 새 템플릿으로 저장한다(복제) */
export async function copyTemplateAction(content: Template): Promise<Checked<SavedTemplate>>
{
    return checkedCall(Saved, templatesPost, paths.templatesApi(), "POST", {}, { content });
}

/** 팀을 뽑아 버전 1 로 저장한다 */
export async function templateFromTeamAction(teamId: string): Promise<Checked<SavedTemplate>>
{
    return checkedCall(Saved, templatesPost, paths.templatesApi(), "POST", {}, { teamId });
}

/** 넣기 전의 계획. 아무것도 만들지 않는다. 계획이 서지 않으면 고칠 곳이 422 로 온다 */
export async function planInjectionAction(id: string, draft: InjectDraft): Promise<Checked<PlanView>>
{
    return checkedCall(PlanView, planPost, paths.templatePlanApi(id), "POST", { id }, draft);
}

/** 템플릿을 조직에 넣는다. 끝나면 새 팀의 번호가 온다 */
export async function injectTemplateAction(id: string, draft: InjectDraft): Promise<Checked<Injected>>
{
    return checkedCall(Injected, injectPost, paths.templateInjectApi(id), "POST", { id }, draft);
}

const Opened = Schema.Struct({ id: Schema.String });

/** 팀이 실행되는 템플릿의 프로젝트 템플릿대로 프로젝트를 연다. 팀 코디네이터가 없으면 409 다 */
export async function openFromTemplateAction(teamId: string, name: string): Promise<Sent<typeof Opened.Type>>
{
    return readRoute(Opened, teamProjectsPost, paths.teamTemplateProjectsApi(teamId), { method: "POST", params: { id: teamId }, body: { name } });
}
