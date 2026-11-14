import { connection } from "next/server";
import { Option, Schema } from "effect";

import { ShareAccess } from "@os-playground/agents";
import { driveShares, shareDriveFile, unshareDriveFile } from "@os-playground/kernel";

import { parseSpace, spaceParam } from "@/lib/drive";

import { callerOf, NO_PATH, NO_SPACE, pathOf, spaceOf } from "../../_lib/drive";
import { actorNames } from "../../_lib/people";
import { asPerson } from "../../_lib/kernel";

/**
 * 파일 하나의 공유(`?space=<주인 공간>&path=`). `GET` 은 공유 화면(공유할 수 있는지 · 지금 공유 · 선택할 수 있는 공간), `PUT` 은 공유하거나 권한을
 * 바꾸고(`{ target, access }`), `DELETE ?…&share=<공유의 번호>`(또는 `&target=<공유받은 공간>`)는 공유를 거둔다.
 *
 * ⚠ 공유는 사람만 한다. 창의 사람의 자격으로만 호출하고, 판정은 커널의 공유 창구(도메인의 `shareVerdict`)가 한다. 주인 공간에 쓸 수 없으면 403 이다.
 * ⚠ 파일을 관리하는 사람에게는 자기가 볼 수 없는 대상 공간의 공유도 싣되 공간과 이름은 `null` 로 둔다(2026-11-06). 비공개 공간의 이름이 새지 않게
 *    하려는 것이고, 거둘 때는 공유의 번호로 가리킨다.
 * ⚠ 그 파일을 읽지 못하는 사람에게는 파일이 없는 것으로 답한다(404). 볼 수 없는 공간에 공유하려 해도 그 공간이 없는 것으로 답한다(404).
 */
const Body = Schema.Struct({ target: Schema.String, access: ShareAccess });

const MISSING = (): Response => Response.json({ error: "파일을 찾지 못했어요." }, { status: 404 });

const NOT_WRITER = (): Response => Response.json({ error: "이 파일이 있는 공간에 쓸 수 있는 사람만 공유할 수 있어요." }, { status: 403 });

export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const space = spaceOf(request);
    const path = pathOf(request);

    if (space === undefined)
    {
        return NO_SPACE();
    }

    if (path === null)
    {
        return NO_PATH();
    }

    const [view, names] = await Promise.all([driveShares(space, path, callerOf(kernel), kernel), actorNames(kernel)]);

    return view === undefined
        ? MISSING()
        : Response.json({
            canShare: view.canShare,
            shares: view.shares.map((share) => ({
                id: share.id,
                space: share.visible ? spaceParam(share.target) : null,
                name: share.visible ? share.name : null,
                access: share.access,
                by: names.users[share.sharedBy] ?? "사람",
                updatedAt: share.updatedAt,
            })),
            targets: view.targets.map((target) => ({ space: spaceParam(target.scope), name: target.name })),
        });
});

export const PUT = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const space = spaceOf(request);
    const path = pathOf(request);
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));
    const target = Option.isSome(body) ? parseSpace(body.value.target) : undefined;

    if (space === undefined)
    {
        return NO_SPACE();
    }

    if (path === null)
    {
        return NO_PATH();
    }

    if (Option.isNone(body) || target === undefined)
    {
        return Response.json({ error: "공유할 공간과 권한을 선택해 주세요." }, { status: 400 });
    }

    const outcome = await shareDriveFile(space, path, target, body.value.access, callerOf(kernel), kernel);

    switch (outcome.kind)
    {
        case "missing":
            return MISSING();
        case "denied":
            return NOT_WRITER();
        case "invalid":
            return outcome.reason === "same-space"
                ? Response.json({ error: "이 파일이 있는 공간 말고 다른 공간을 선택해 주세요." }, { status: 400 })
                : Response.json({ error: "공유할 공간을 찾지 못했어요." }, { status: 404 });
        case "shared":
            return Response.json({ space: spaceParam(outcome.share.target), access: outcome.share.access });
    }
});

export const DELETE = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const space = spaceOf(request);
    const path = pathOf(request);
    const params = new URL(request.url).searchParams;
    const share = params.get("share");
    const target = share === null || share === "" ? parseSpace(params.get("target")) : { share };

    if (space === undefined || target === undefined)
    {
        return NO_SPACE();
    }

    if (path === null)
    {
        return NO_PATH();
    }

    const outcome = await unshareDriveFile(space, path, target, callerOf(kernel), kernel);

    switch (outcome.kind)
    {
        case "missing":
            return Response.json({ error: "공유를 찾지 못했어요." }, { status: 404 });
        case "denied":
            return NOT_WRITER();
        case "removed":
            return Response.json({ kind: "removed" });
    }
});
