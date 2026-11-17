import type { SpaceScope } from "@os-playground/agents";
import { isLinkFile, readLink } from "@os-playground/apps";
import { Schema } from "effect";

import { driveFileHistory, listSpace, listSpaces, readDriveFile, spaceToWiden, writeDriveFile, type DriveCaller } from "../drive";
import { linkToolsFor } from "../drive-link-openers";
import { defineTool, type SystemTool, type ToolCaller, type ToolOutcome } from "./registry";

/**
 * 드라이브의 시스템 도구 넷. 서버의 드라이브 API(`../drive.ts`)를 그대로 에이전트에게 연다.
 *
 * ⚠ **처리기는 세션의 자격(`session_actor`)으로 드라이브 API 를 호출한다.** 드라이브 API 가 그 세션을 연 배포를 찾아 도메인의
 *    `canRead` · `canWrite` 로 판정하고, 버전에 세션과 배포를 함께 적는다. 이 파일은 판정하지 않고 결과를 모델이 읽을 말로 옮긴다.
 * ⚠ **읽지 못하는 공간은 거절이 아니라 「찾지 못했다」로 답한다.** 남의 팀 공간이 있다는 것도 알리지 않는다. 읽을 수 있지만 쓰지
 *    못하는 공간에만 쓰기를 거절한다.
 * ⚠ 공간은 문자열 하나(`org` · `team:<팀 번호>` · `project:<프로젝트 번호>`)로 주고받는다. 모델은 `drive.list` 를 공간 없이 호출해
 *    번호를 알아낸다.
 * ⚠ 지금 세션의 청중보다 넓은 공간(비공개 채널에서 공개 채널의 공간 · DM 에서 채널의 공간)에 쓰면 드라이브 API 가 막고, 그 이유를 따로 알린다(`WIDER_SPACE`).
 * ⚠ DM 에서는 DM 을 연 사람이 쓸 수 있는 공간이면 쓰기 전에 그 사람에게 묻는다(`widens`, 2026-11-06). 허락받은 호출(`approved`)만 쓰고,
 *    거절하면 같은 문구(`WIDER_SPACE`)로 답한다. 목록에는 그 공간을 쓸 수 있다고 표시하고 `asks` 를 붙인다.
 * ⚠ 쓰기는 삭제하지 않는다. 삭제하는 도구는 따로 두고, 그때 되돌릴 수 없는 일(`destructive`)인지 다시 정한다.
 * ⚠ **링크 파일(`.link`)을 읽으면 주소(`link`)와 그 주소를 열 수 있는 설치한 앱(`openers`: 앱 · 이름 · 모델이 호출할 도구 이름)을 함께 준다**(2026-11-06).
 *    에이전트는 그 도구를 `{ url }` 로 바로 호출한다. 열 수 있는 앱은 지금 「드라이브 링크 열기」를 가진 앱뿐이고, 그 도구를 호출하는 자격은 여느 앱 도구처럼 그 세션의 것이다.
 * ⚠ **공유받은 파일은 공간의 목록에 `shared`(주인 공간 · 그 이름 · 권한)를 달고 선다.** 그 파일을 읽고 고칠 때는 주인 공간의 번호(`shared.space`)를
 *    준다. 파일의 주소는 항상 (주인 공간, 경로)라서 공유받은 공간에 같은 경로의 파일이 있어도 헷갈리지 않는다. 공유하는 도구는 두지 않는다(사람만 공유한다).
 */
const SPACE = /^(org|team:[^\s:]+|project:[^\s:]+|agent:[^\s:]+|dm:[^\s:]+:[^\s:]+)$/;

const space = Schema.String.check(Schema.isPattern(SPACE)).annotate({
    description: "공간 번호. 공용은 `org`, 팀은 `team:<팀 번호>`, 프로젝트는 `project:<프로젝트 번호>`, 에이전트는 `agent:<배포 번호>`, DM 은 `dm:<배포 번호>:<사람 번호>` 다. drive_list 를 공간 없이 호출해 알아낸다",
});

const path = Schema.String.check(Schema.isMinLength(1)).annotate({ description: "공간 안의 상대 경로. 예: `drafts/brief.md`" });

/** 공간 문자열. DB 의 범위를 모델이 주고받는 문자열로 옮긴다 */
export const spaceId = (scope: SpaceScope): string =>
{
    switch (scope.kind)
    {
        case "org":
            return "org";
        case "team":
            return `team:${scope.teamId}`;
        case "project":
            return `project:${scope.projectId}`;
        case "agent":
            return `agent:${scope.instanceId}`;
        case "dm":
            return `dm:${scope.instanceId}:${scope.userId}`;
    }
};

/** 공간 문자열을 DB 의 범위로 옮긴다. 입력은 이미 `SPACE` 의 꼴을 지났으므로 콜론은 DM 이 둘, 나머지가 많아야 하나다 */
export const scopeOf = (id: string): SpaceScope =>
{
    const [kind = "", ref = "", user = ""] = id.split(":");

    switch (kind)
    {
        case "team":
            return { kind: "team", teamId: ref };
        case "project":
            return { kind: "project", projectId: ref };
        case "agent":
            return { kind: "agent", instanceId: ref };
        case "dm":
            return { kind: "dm", instanceId: ref, userId: user };
        default:
            return { kind: "org" };
    }
};

const bySession = (caller: ToolCaller): DriveCaller => ({ type: "session_actor", sessionId: caller.sessionId, ...(caller.approved === true ? { approved: true } : {}) });

const ok = (data: Readonly<Record<string, unknown>>): ToolOutcome => ({ ok: true, data });

const fail = (message: string): ToolOutcome => ({ ok: false, message });

const NO_SPACE = "그 공간을 찾지 못했어요. 없는 공간이거나 이 에이전트가 읽을 수 없는 공간이에요. drive_list 를 공간 없이 호출해 읽을 수 있는 공간을 보세요.";
const NO_FILE = "그 파일을 찾지 못했어요. 없는 파일이거나 이 에이전트가 읽을 수 없는 공간이에요. drive_list 로 공간의 파일을 보세요.";
const DENIED = "이 공간에는 쓸 수 없어요. 읽기만 할 수 있는 공간이에요. drive_list 를 공간 없이 호출해 writable 이 true 인 공간을 선택하세요.";
export const WIDER_SPACE = "이 공간은 지금 세션보다 보는 사람이 많아서 여기서는 쓸 수 없어요. 이 세션의 채널 공간에 쓰거나, 그 공간의 채널에서 다시 부탁해 주세요.";
const CONFLICT = "그 사이 다른 이가 이 파일을 고쳤어요. drive_read 로 지금 버전을 읽고, 그 버전 번호를 baseVersion 으로 주어 다시 쓰세요.";
const INVALID = "쓸 수 없는 경로이거나 4MB 를 넘는 내용이에요. 경로는 공간 안의 상대 경로(`..` 없이)로 적어 주세요.";

/** 텍스트로 넘기지 못하는 파일의 안내. 받을 경로는 사람의 드라이브 화면이다 */
const notText = (mediaType: string, size: number): string =>
    `글로 읽을 수 없는 파일이에요(${mediaType}, ${size}바이트). 그림 · PDF 같은 파일이거나 1MB 를 넘는 글이에요. 사람은 드라이브 화면에서 이 파일을 열거나 받을 수 있어요.`;

export const driveList = defineTool({
    name: "drive.list",
    description: "조직 드라이브를 본다. space 를 비우면 이 에이전트가 읽을 수 있는 공간(번호 · 이름 · 쓸 수 있는지 · 쓰기 전에 이 세션을 연 사람에게 묻는지)을, space 를 주면 그 공간의 지금 파일(경로 · 버전 · 바이트 수 · 형식 · 고친 시각)을 돌려준다. 다른 공간에서 공유받은 파일은 shared(주인 공간의 번호 space · 이름 · 권한 view/edit)가 붙어 뒤에 서고, 그 파일은 drive_read · drive_write 의 space 에 shared.space 를 주어 읽고 고친다. 내용은 싣지 않는다.",
    input: Schema.Struct({ space: Schema.optionalKey(space) }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        if (input.space === undefined)
        {
            const found = await listSpaces(bySession(caller), config);

            return found === undefined ? fail(NO_SPACE) : ok({ spaces: found.map((each) => ({ space: spaceId(each.scope), name: each.name, writable: each.writable, ...(each.asks === true ? { asks: true } : {}) })) });
        }

        const files = await listSpace(scopeOf(input.space), bySession(caller), config);

        return files === undefined
            ? fail(NO_SPACE)
            : ok({
                space: input.space,
                files: files.map((file) => ({
                    path: file.path,
                    version: file.version,
                    size: file.size,
                    mediaType: file.mediaType,
                    updatedAt: file.updatedAt,
                    ...(file.shared === undefined ? {} : { shared: { space: spaceId(file.shared.owner), name: file.shared.name, access: file.shared.access } }),
                })),
            });
    },
});

export const driveRead = defineTool({
    name: "drive.read",
    description: "드라이브의 파일 하나를 읽는다. 글 파일이면 지금 내용과 버전 번호를, 그림 · PDF 처럼 글이 아닌 파일(이나 1MB 를 넘는 글)이면 내용 없이 버전 번호 · 형식 · 바이트 수와 받을 길을 돌려준다. 링크 파일(.link)이면 주소(link.url · link.title)와 그 주소를 열 수 있는 설치한 앱(openers: app · name · tool)을 함께 돌려주고, 그 링크를 앱으로 열려면 openers 의 tool 을 { url } 로 호출한다. 공유받은 파일은 space 에 주인 공간의 번호(drive_list 의 shared.space)를 준다. 고쳐 쓸 때는 이 버전 번호를 drive_write 의 baseVersion 으로 준다.",
    input: Schema.Struct({ space, path }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const file = await readDriveFile(scopeOf(input.space), input.path, bySession(caller), config);

        if (file === undefined)
        {
            return fail(NO_FILE);
        }

        const link = file.content !== null && isLinkFile(file.path, file.mediaType) ? readLink(file.content) : undefined;

        if (link?.ok === true)
        {
            return ok({ space: input.space, path: file.path, version: file.version, content: file.content, link: link.link, openers: await linkToolsFor(link.link.url, config), updatedAt: file.updatedAt });
        }

        return file.content === null
            ? ok({ space: input.space, path: file.path, version: file.version, mediaType: file.mediaType, size: file.size, content: null, note: notText(file.mediaType, file.size), updatedAt: file.updatedAt })
            : ok({ space: input.space, path: file.path, version: file.version, content: file.content, updatedAt: file.updatedAt });
    },
});

export const driveWrite = defineTool({
    name: "drive.write",
    description: "드라이브에 파일 하나를 새 버전으로 쓴다. 지난 버전은 삭제하지 않고 내력에 남는다. baseVersion 을 주면 그 사이 남이 고친 파일은 덮지 않는다(새 파일은 0). 쓸 수 있는 공간은 drive_list 의 writable 이 true 인 공간뿐이다. asks 가 true 인 공간은 쓰기 전에 이 세션을 연 사람에게 묻고, 허락받으면 쓴다. 고치기(edit)로 공유받은 파일은 space 에 주인 공간의 번호(shared.space)를 주어 고치고, 그 파일의 새 버전으로 쌓인다.",
    input: Schema.Struct({
        space,
        path,
        content: Schema.String.annotate({ description: "파일의 새 내용 전체(글). 4MB 까지다" }),
        baseVersion: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "읽은 버전 번호. 새 파일은 0" })),
    }),
    access: "deployment",
    readOnly: false,
    widens: async (input, caller, config) =>
    {
        const name = await spaceToWiden(scopeOf(input.space), input.path, bySession(caller), config);

        return name === undefined ? undefined : { widening: { place: "space", name, file: input.path }, refusal: WIDER_SPACE };
    },
    run: async (input, caller, config) =>
    {
        const written = await writeDriveFile(
            scopeOf(input.space),
            { path: input.path, content: input.content, ...(input.baseVersion === undefined ? {} : { baseVersion: input.baseVersion }) },
            bySession(caller),
            config,
        );

        switch (written?.kind)
        {
            case undefined:
                return fail(NO_SPACE);
            case "written":
                return ok({ space: input.space, path: written.version.path, version: written.version.version, operation: written.version.operation });
            case "unchanged":
                return ok({ space: input.space, path: input.path, unchanged: true });
            case "denied":
                return fail(written.wider === true ? WIDER_SPACE : DENIED);
            case "conflict":
                return fail(CONFLICT);
            case "invalid":
                return fail(written.reason ?? INVALID);
        }
    },
});

export const driveHistory = defineTool({
    name: "drive.history",
    description: "드라이브의 파일 하나가 거친 버전을 차례대로 돌려준다(버전 번호 · 만들기 · 고치기 · 삭제하기 · 쓴 이 · 시각). 내용은 싣지 않는다.",
    input: Schema.Struct({ space, path }),
    access: "deployment",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const versions = await driveFileHistory(scopeOf(input.space), input.path, bySession(caller), config);

        return versions === undefined
            ? fail(NO_SPACE)
            : ok({ space: input.space, path: input.path, versions: versions.map((version) => ({ version: version.version, operation: version.operation, author: version.author, createdAt: version.createdAt })) });
    },
});

export const DRIVE_TOOLS: ReadonlyArray<SystemTool> = [driveList, driveRead, driveWrite, driveHistory];
