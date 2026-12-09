import type { FileAuthor, FileVersion, SpaceScope } from "@os-playground/agents";

/**
 * 조직 드라이브를 화면과 창구가 함께 읽는 모양. 공간을 주소의 한 칸으로 적고 다시 읽으며, 버전을 쓴 이와 버전의 동작을 사람이 읽는 말로 옮긴다.
 *
 * ⚠ 공간은 `?space=` 한 칸으로 싣는다: `org` · `project:<번호>` · `agent:<고용한 에이전트 번호>` · `dm:<고용한 에이전트 번호>:<사람 번호>`. 공용 공간에는 번호가 없어 경로 조각으로 적으면
 *    자리가 비기 때문이다.
 * ⚠ 쓴 이의 이름은 서버가 DB 에서 찾아 넘긴다. 이름을 찾지 못한 고용한 에이전트는 삭제한 고용한 에이전트로 친다. 버전은 덧붙이기만 해서 쓴 고용한 에이전트가
 *    사라진 뒤에도 남는다.
 */
export const spaceParam = (scope: SpaceScope): string =>
{
    switch (scope.kind)
    {
        case "org":
            return "org";
        case "project":
            return `project:${scope.projectId}`;
        case "agent":
            return `agent:${scope.instanceId}`;
        case "dm":
            return `dm:${scope.instanceId}:${scope.userId}`;
    }
};

/** `spaceParam` 이 적은 칸을 다시 읽는다. 모양이 다르거나 번호가 비면 `undefined` 다 */
export const parseSpace = (value: string | null): SpaceScope | undefined =>
{
    if (value === "org")
    {
        return { kind: "org" };
    }

    const dm = /^dm:([^:]+):([^:]+)$/.exec(value ?? "");

    if (dm !== null)
    {
        return { kind: "dm", instanceId: dm[1] ?? "", userId: dm[2] ?? "" };
    }

    // ⚠ 팀 공간(`team:<번호>`)은 2026-11-20 에 걷어 공간으로 읽지 않는다
    const match = /^(project|agent):(.+)$/.exec(value ?? "");
    const [, kind, ref = ""] = match ?? [];

    switch (kind)
    {
        case "project":
            return { kind: "project", projectId: ref };
        case "agent":
            return { kind: "agent", instanceId: ref };
        default:
            return undefined;
    }
};

/** 쓴 이의 이름을 찾는 표. 사람은 사람 번호로, 고용한 에이전트는 고용한 에이전트 번호로 찾는다 */
export interface ActorNames
{
    readonly users: Readonly<Record<string, string>>;
    readonly instances: Readonly<Record<string, string>>;
}

/** 버전을 쓴 이. 사람은 그 이름, 세션은 그 세션을 연 고용한 에이전트의 세션, 앱은 「앱」, 백그라운드 정리기는 「메모리 정리」, 드라이브 밖에서 쓴 것은 「외부 변경」이다 */
export const authorLabel = (author: FileAuthor, names: ActorNames): string =>
{
    switch (author.type)
    {
        case "user_actor":
            return names.users[author.userId] ?? "사람";
        case "session_actor":
            return `${names.instances[author.instanceId] ?? "삭제한 고용한 에이전트"}의 세션`;
        case "app_actor":
            return "앱";
        case "compiler_actor":
            return "메모리 정리";
        case "system_actor":
            return "외부 변경";
    }
};

const OPERATIONS: Readonly<Record<FileVersion["operation"], string>> = { created: "만듦", modified: "고침", deleted: "지움" };

export const operationLabel = (operation: FileVersion["operation"]): string => OPERATIONS[operation];
