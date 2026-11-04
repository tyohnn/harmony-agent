import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 세션의 꼬리표. 사람이 바꾼 이름, 보관 여부, 속한 프로젝트를 `.sessions/meta/<세션 번호>.json` 에 둔다.
 *
 * ⚠ **세션 기록(사건)과 나눠 둔다.** 기록은 녹취와 같은 형식이라 덧붙이기만 한다. 이름을 바꾸는 일은 사건이 아니라 꼬리표다.
 * ⚠ 읽지 못하는 꼬리표는 없는 것으로 친다.
 */
export interface SessionMeta
{
    readonly title?: string;
    readonly archived?: boolean;
    readonly projectId?: string;
    readonly pinned?: boolean;
}

const metaFile = (root: string, id: string): string => join(root, ".sessions", "meta", `${id}.json`);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const readMeta = (root: string, id: string): SessionMeta =>
{
    const file = metaFile(root, id);

    if (!existsSync(file))
    {
        return {};
    }

    try
    {
        const value: unknown = JSON.parse(readFileSync(file, "utf8"));

        if (!isRecord(value))
        {
            return {};
        }

        return {
            ...(typeof value.title === "string" ? { title: value.title } : {}),
            ...(typeof value.archived === "boolean" ? { archived: value.archived } : {}),
            ...(typeof value.projectId === "string" ? { projectId: value.projectId } : {}),
            ...(typeof value.pinned === "boolean" ? { pinned: value.pinned } : {}),
        };
    }
    catch
    {
        return {};
    }
};

export const writeMeta = (root: string, id: string, change: SessionMeta): SessionMeta =>
{
    const next = { ...readMeta(root, id), ...change };

    mkdirSync(join(root, ".sessions", "meta"), { recursive: true });
    writeFileSync(metaFile(root, id), `${JSON.stringify(next, null, 2)}\n`);

    return next;
};

export const removeMeta = (root: string, id: string): void => rmSync(metaFile(root, id), { force: true });
