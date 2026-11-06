import type { AttachItem, AttachTarget } from "@os-playground/agents";

/**
 * 붙이기 창구의 주소에 싣는 글(`team:<번호>` · `agent:<번호>` · `app:<번호>` · `skill:<번호>`)과 도메인의 값(`AttachTarget` · `AttachItem`)을 오간다.
 * 창구와 화면이 함께 쓴다.
 *
 * ⚠ 종류를 모르거나 번호가 비면 `undefined` 다. 번호가 이 조직의 것인지는 커널이 본다.
 */
export const targetKey = (target: AttachTarget): string =>
    target.kind === "team" ? `team:${target.teamId}` : target.kind === "project" ? `project:${target.projectId}` : `agent:${target.instanceId}`;

export const itemKey = (item: AttachItem): string => (item.kind === "app" ? `app:${item.appId}` : `skill:${item.skillId}`);

const split = (text: string | null | undefined): readonly [string, string] | undefined =>
{
    const at = text?.indexOf(":") ?? -1;

    if (text === null || text === undefined || at <= 0 || at === text.length - 1)
    {
        return undefined;
    }

    return [text.slice(0, at), text.slice(at + 1)];
};

export const parseTarget = (text: string | null | undefined): AttachTarget | undefined =>
{
    const parts = split(text);

    switch (parts?.[0])
    {
        case "team":
            return { kind: "team", teamId: parts[1] };
        case "project":
            return { kind: "project", projectId: parts[1] };
        case "agent":
            return { kind: "agent", instanceId: parts[1] };
        default:
            return undefined;
    }
};

export const parseItem = (text: string | null | undefined): AttachItem | undefined =>
{
    const parts = split(text);

    switch (parts?.[0])
    {
        case "app":
            return { kind: "app", appId: parts[1] };
        case "skill":
            return { kind: "skill", skillId: parts[1] };
        default:
            return undefined;
    }
};
