import { connection } from "next/server";
import { Option, Schema } from "effect";

import { BLOCK_KINDS, TASK_TEXT_LIMITS, type TaskAction } from "@os-playground/agents";
import { changeBoard, projectBoard, type BoardChangeResult } from "@os-playground/kernel";

import { boardRefusalResponse } from "../../../_lib/boardRefusal";
import { asPerson } from "../../../_lib/kernel";
import { viewOnlyResponse } from "../../../_lib/viewOnly";

/**
 * 프로젝트의 보드(2026-11-23, `docs/research/프로젝트-보드-계획.md` 2단계). 사람의 창구이고 보드 화면(4단계)이 이것을 읽고 고친다.
 * 에이전트의 작업 도구와 같은 커널의 길(`createProjectTask` · `actOnTask`)을 지나 도메인의 판정을 받는다.
 *
 * | 메서드 | 몸 | 하는 일 |
 * |---|---|---|
 * | GET | | 작업 트리 · 뿌리 작업의 카드 · `editable` |
 * | POST | `{ title, brief?, parent?, needs?, candidate?, dueAt?, thread? }` | 작업을 만든다(`thread` 는 이미 있는 스레드를 작업으로 올린다) |
 * | PATCH | `{ task, action, kind?, reason?, result?, answer? }` | 담당하기 · 해제 · 막기 · 풀기 · 완료 · 실패 · 취소 · 다시 열기 |
 *
 * ⚠ 없거나 볼 수 없는 프로젝트 · 그 프로젝트에 없는 작업은 404, 만든 사람이 아니면 403 · `reason: "view-only"`, 판정의 거절은 409 · `reason` 과 이유마다의 글
 *   (`_lib/boardRefusal.ts`), 버전이 어긋나면 409 · `reason: "conflict"` 다.
 */
type Params = { params: Promise<{ id: string }> };

const text = (limit: number): Schema.Codec<string, string> => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(limit));

const Create = Schema.Struct({
    title: text(TASK_TEXT_LIMITS.title),
    brief: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(TASK_TEXT_LIMITS.brief))),
    parent: Schema.optionalKey(Schema.String),
    needs: Schema.optionalKey(Schema.Array(Schema.String)),
    candidate: Schema.optionalKey(Schema.String),
    dueAt: Schema.optionalKey(Schema.String),
    thread: Schema.optionalKey(Schema.String),
});

const Act = Schema.Struct({
    task: Schema.String,
    action: Schema.Literals(["claim", "release", "block", "unblock", "complete", "fail", "cancel", "reopen"]),
    kind: Schema.optionalKey(Schema.Literals(BLOCK_KINDS)),
    reason: Schema.optionalKey(Schema.String),
    result: Schema.optionalKey(Schema.String),
    answer: Schema.optionalKey(Schema.String),
});

const MISSING = { error: "프로젝트나 작업을 찾을 수 없어요." };

const actionOf = (body: typeof Act.Type): TaskAction | undefined =>
{
    switch (body.action)
    {
        case "block":
            return body.kind === undefined ? undefined : { kind: "block", block: { kind: body.kind, reason: body.reason ?? "" } };
        case "complete":
            return { kind: "complete", result: body.result ?? "" };
        case "fail":
            return { kind: "fail", ...(body.result === undefined ? {} : { result: body.result }) };
        default:
            return { kind: body.action };
    }
};

const answer = (changed: BoardChangeResult): Response =>
{
    switch (changed.kind)
    {
        case "ok":
            return Response.json({ task: changed.task, ...(changed.thread === undefined ? {} : { thread: changed.thread }) });
        case "missing":
            return Response.json(MISSING, { status: 404 });
        case "view-only":
            return viewOnlyResponse("보드를 고칠");
        case "conflict":
            return Response.json({ error: "그사이 작업이 바뀌었어요. 새로고침한 뒤 다시 해 주세요.", reason: "conflict", task: changed.task }, { status: 409 });
        case "refused":
            return boardRefusalResponse(changed.reason);
        case "invalid":
            return Response.json({ error: "로그인하면 보드를 고칠 수 있어요." }, { status: 401 });
    }
};

const bodyOf = async <A>(schema: Schema.Codec<A, unknown>, request: Request): Promise<A | undefined> =>
    Option.getOrUndefined(Schema.decodeUnknownOption(schema)(await request.json().catch(() => null)));

const badBody = (): Response => Response.json({ error: "요청 본문의 형식이 맞지 않아요." }, { status: 400 });

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const board = await projectBoard((await params).id, kernel);

    return board === undefined ? Response.json(MISSING, { status: 404 }) : Response.json(board);
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = await bodyOf(Create, request);

    if (body === undefined)
    {
        return badBody();
    }

    return answer(await changeBoard((await params).id, {
        kind: "create",
        draft: {
            title: body.title,
            ...(body.brief === undefined ? {} : { brief: body.brief }),
            ...(body.parent === undefined ? {} : { parentId: body.parent }),
            ...(body.needs === undefined ? {} : { needs: body.needs }),
            ...(body.candidate === undefined ? {} : { candidateId: body.candidate }),
            ...(body.dueAt === undefined ? {} : { dueAt: body.dueAt }),
            ...(body.thread === undefined ? {} : { threadId: body.thread }),
        },
    }, kernel));
});

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = await bodyOf(Act, request);
    const action = body === undefined ? undefined : actionOf(body);

    if (body === undefined || action === undefined)
    {
        return badBody();
    }

    return answer(await changeBoard((await params).id, { kind: "act", taskId: body.task, action, ...(body.answer === undefined ? {} : { answer: body.answer }) }, kernel));
});
