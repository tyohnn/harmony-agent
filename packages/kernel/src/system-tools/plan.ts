import { nextOrdinal, PLAN_LIMIT, PLAN_STATUSES, PLAN_TITLE_LIMIT, planTitle, sameChannel, type PlanItem, type PlanPatch } from "@os-playground/agents";
import { Schema } from "effect";

import type { ChannelInfo } from "../channel-context";
import type { KernelConfig } from "../config";
import { channel, coordinated, fail, NO_CHANNEL, NO_THREAD, notCoordinator, ok, preview, reach, reachable, WIDER_CHANNEL, widensChannel, widerThanAudience } from "./channel";
import { defineTool, type SystemTool, type ToolCaller, type ToolOutcome } from "./registry";
import { loggedAs } from "../failure";

/**
 * 채널의 계획 도구 둘(2026-11-06, 사람의 결정). 팀 채널 · 프로젝트 채널마다 작업 목록 하나가 장부(`plan_item`)에 있고, 창의 「계획」 탭이 같은 목록을
 * 보인다. 클로드 코드의 작업 목록(`TaskCreate`)은 그 세션 안의 것이라 그대로 두고, 이 계획은 채널에 남아 여러 스레드가 함께 본다.
 *
 * - `plan.view`: 구성원이고 그 세션의 청중이 볼 수 있는 채널의 계획을 읽는다. 채널을 비우면 그런 채널 모두다. 묻지 않는다.
 * - `plan.update`: 그 채널의 코디네이터만 더하고 고치고 삭제한다. 맡은 이는 그 채널의 에이전트 구성원이고, 스레드를 짝지으면 그 스레드가 끝날 때 끝남이 된다.
 *
 * ⚠ 쓰기는 채널 도구와 같은 청중 규칙을 따른다(`widerThanAudience` · DM 에서 묻기 `widensChannel`).
 */
const status = Schema.Literals(PLAN_STATUSES).annotate({ description: "pending(할 일) · in_progress(하는 중) · completed(끝남)" });

const title = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(PLAN_TITLE_LIMIT)).annotate({ description: "작업 한 줄. 명령형으로 적는다(「카피 쓰기」)" });

const activeForm = Schema.String.check(Schema.isMaxLength(PLAN_TITLE_LIMIT)).annotate({ description: "하는 중일 때 보일 말(「카피를 쓰는 중」). 빈 글이면 삭제한다" });

const owner = Schema.String.annotate({ description: "맡은 에이전트 구성원의 이름이나 배포 번호(agent_list). 빈 글이면 삭제한다" });

const thread = Schema.String.annotate({ description: "짝지을 스레드의 뿌리 메시지 번호(thread_open 의 답 · channel_read). 그 스레드가 끝나면 이 작업이 끝남이 된다. 빈 글이면 삭제한다" });

const itemLine = (item: PlanItem, info: ChannelInfo): Readonly<Record<string, unknown>> => ({
    id: item.id,
    title: item.title,
    status: item.status,
    ...(item.activeForm === undefined ? {} : { activeForm: item.activeForm }),
    ...(item.ownerId === undefined ? {} : { owner: info.names.get(item.ownerId) ?? item.ownerId }),
    ...(item.threadId === undefined ? {} : { thread: item.threadId }),
});

const planOf = async (info: ChannelInfo, config: KernelConfig): Promise<Readonly<Record<string, unknown>>> => ({
    channel: info.key,
    name: info.name,
    items: (await config.store.listPlanItems(config.tenantId, info.scope)).map((item) => itemLine(item, info)),
});

export const planView = defineTool({
    name: "plan.view",
    description: "채널의 계획(작업 목록)을 읽는다. 작업마다 번호 · 제목 · 상태(pending · in_progress · completed) · 하는 중의 말 · 맡은 이 · 짝지은 스레드가 있다. channel 을 비우면 읽을 수 있는 채널 모두의 계획을 준다. 이 세션 안의 할 일은 TaskCreate 를 쓰고, 채널이 함께 볼 계획은 이 도구다.",
    input: Schema.Struct({ channel: Schema.optionalKey(channel) }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        if (input.channel === undefined)
        {
            return ok({ channels: await Promise.all((await reachable(caller, config)).map((info) => planOf(info, config))) });
        }

        const info = await reach(input.channel, caller, config);

        return info === undefined ? fail(NO_CHANNEL) : ok(await planOf(info, config));
    },
});

/** 맡은 이를 그 채널의 에이전트 구성원으로 찾는다. 빈 글이면 삭제한다(`null`), 찾지 못하면 `undefined` 다 */
const ownerOf = (text: string | undefined, info: ChannelInfo): string | null | undefined | "missing" =>
{
    if (text === undefined)
    {
        return undefined;
    }

    const wanted = text.trim();

    if (wanted === "")
    {
        return null;
    }

    return info.roster.find((member) => member.name === wanted || member.instanceId === wanted)?.instanceId ?? "missing";
};

const cleared = (text: string | undefined): string | null | undefined => (text === undefined ? undefined : text.trim() === "" ? null : text.trim());

const Add = Schema.Struct({ title, active_form: Schema.optionalKey(activeForm), owner: Schema.optionalKey(owner), thread: Schema.optionalKey(thread) });

const Update = Schema.Struct({
    id: Schema.String.annotate({ description: "고칠 작업의 번호(plan_view)" }),
    title: Schema.optionalKey(title),
    status: Schema.optionalKey(status),
    active_form: Schema.optionalKey(activeForm),
    owner: Schema.optionalKey(owner),
    thread: Schema.optionalKey(thread),
});

const changeSummary = (input: { readonly add?: ReadonlyArray<{ readonly title: string }>; readonly update?: ReadonlyArray<{ readonly id: string; readonly title?: string; readonly status?: string }>; readonly remove?: ReadonlyArray<string> }): string =>
    preview([
        ...(input.add ?? []).map((each) => `+ ${each.title}`),
        ...(input.update ?? []).map((each) => `~ ${each.title ?? each.id}${each.status === undefined ? "" : ` → ${each.status}`}`),
        ...(input.remove ?? []).map((id) => `- ${id}`),
    ].join("\n"));

const PlanUpdate = Schema.Struct({
    channel,
    add: Schema.optionalKey(Schema.Array(Add).annotate({ description: "맨 뒤에 더할 작업들. 새 작업은 pending 으로 선다" })),
    update: Schema.optionalKey(Schema.Array(Update).annotate({ description: "고칠 작업들. 준 칸만 바뀐다" })),
    remove: Schema.optionalKey(Schema.Array(Schema.String).annotate({ description: "삭제할 작업의 번호들" })),
});

const apply = async (info: ChannelInfo, input: typeof PlanUpdate.Type, caller: ToolCaller, config: KernelConfig): Promise<ToolOutcome> =>
{
    const by = { type: "instance", instanceId: caller.instanceId } as const;
    const now = new Date().toISOString();
    const items = await config.store.listPlanItems(config.tenantId, info.scope);
    const known = new Set(items.map((item) => item.id));
    const adds = input.add ?? [];

    if (items.length - (input.remove ?? []).filter((id) => known.has(id)).length + adds.length > PLAN_LIMIT)
    {
        return fail(`한 채널의 계획에는 작업을 ${PLAN_LIMIT}개까지 둘 수 있어요. 끝난 작업을 삭제한 뒤 더해 주세요.`);
    }

    const unknown = [...(input.update ?? []).map((each) => each.id), ...(input.remove ?? [])].filter((id) => !known.has(id));

    if (unknown.length > 0)
    {
        return fail(`이 채널의 계획에 없는 작업이에요: ${unknown.join(", ")}. plan_view 로 번호를 확인해 주세요.`);
    }

    const owners = [...adds, ...(input.update ?? [])].map((each) => ownerOf(each.owner, info));

    if (owners.includes("missing"))
    {
        return fail("맡은 이는 이 채널의 에이전트 구성원이어야 해요. agent_list 로 이름을 확인해 주세요.");
    }

    const threads = [...adds, ...(input.update ?? [])].map((each) => cleared(each.thread)).filter((id): id is string => typeof id === "string");
    const roots = await Promise.all(threads.map((id) => config.store.getChannelMessage(config.tenantId, id).catch(loggedAs(`계획의 스레드를 읽지 못했어요(${id})`, undefined))));

    if (roots.some((root) => root === undefined || !sameChannel(root.channel, info.scope)))
    {
        return fail(NO_THREAD);
    }

    for (const id of input.remove ?? [])
    {
        await config.store.removePlanItem(config.tenantId, id);
    }

    let ordinal = nextOrdinal(items);

    for (const each of input.update ?? [])
    {
        const ownerId = ownerOf(each.owner, info);
        const patch: PlanPatch = {
            ...(each.title === undefined ? {} : { title: planTitle(each.title) ?? each.title }),
            ...(each.status === undefined ? {} : { status: each.status }),
            ...(each.active_form === undefined ? {} : { activeForm: cleared(each.active_form) }),
            ...(ownerId === undefined || ownerId === "missing" ? {} : { ownerId }),
            ...(each.thread === undefined ? {} : { threadId: cleared(each.thread) }),
            updatedBy: by,
            now,
        };

        await config.store.updatePlanItem(config.tenantId, each.id, patch);
    }

    for (const each of adds)
    {
        const ownerId = ownerOf(each.owner, info);
        const activeText = cleared(each.active_form);
        const threadId = cleared(each.thread);

        await config.store.addPlanItem(config.tenantId, {
            id: crypto.randomUUID(),
            channel: info.scope,
            title: planTitle(each.title) ?? each.title,
            status: "pending",
            ...(activeText === undefined || activeText === null ? {} : { activeForm: activeText }),
            ...(ownerId === undefined || ownerId === null || ownerId === "missing" ? {} : { ownerId }),
            ...(threadId === undefined || threadId === null ? {} : { threadId }),
            ordinal,
            updatedBy: by,
            createdAt: now,
        });
        ordinal += 1;
    }

    return ok(await planOf(info, config));
};

export const planUpdate = defineTool({
    name: "plan.update",
    description: `채널의 계획을 고친다. 그 채널의 코디네이터만 호출한다. add 로 작업을 맨 뒤에 더하고, update 로 상태 · 제목 · 하는 중의 말 · 맡은 이 · 짝지은 스레드를 바꾸고, remove 로 삭제한다. 삭제하기 → 고치기 → 더하기 차례로 한 번에 적고 바뀐 계획을 돌려준다. 스레드를 짝지은 작업은 그 스레드가 끝나면(thread_done) 저절로 completed 가 된다. 채널마다 작업은 ${PLAN_LIMIT}개까지다.`,
    input: PlanUpdate,
    access: "coordinator",
    readOnly: false,
    widens: async (input, caller, config) =>
    {
        const info = await coordinated(input.channel, caller, config);

        return info === undefined || !await widensChannel(info, caller, config)
            ? undefined
            : { widening: { place: "channel", name: info.name, message: changeSummary(input) }, refusal: WIDER_CHANNEL };
    },
    run: async (input, caller, config) =>
    {
        const info = await reach(input.channel, caller, config);

        if (info === undefined)
        {
            return fail(NO_CHANNEL);
        }

        if (info.coordinator === undefined || info.coordinator.instanceId !== caller.instanceId)
        {
            return fail(notCoordinator(info.scope));
        }

        if (await widerThanAudience(info, caller, config))
        {
            return fail(WIDER_CHANNEL);
        }

        if ((input.add ?? []).length + (input.update ?? []).length + (input.remove ?? []).length === 0)
        {
            return fail("add · update · remove 가운데 하나는 주세요.");
        }

        return apply(info, input, caller, config);
    },
});

export const PLAN_TOOLS: ReadonlyArray<SystemTool> = [planView, planUpdate];
