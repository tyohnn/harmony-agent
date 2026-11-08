import { Schema } from "effect";

import { MEMORY_FOLDER, MEMORY_INDEX, type SpaceScope } from "@os-playground/agents";

import { paths } from "./paths";
import { read, send, type Sent } from "./request";

/**
 * 메모리 저장소(Console 의 Memory stores). 저장소는 배포마다의 에이전트 공간 `memory/` 폴더라, 저장소의 번호는 배포의 번호이고 파일은 드라이브 창구로 읽고 쓴다.
 *
 * ⚠ 화면의 경로는 Console 처럼 `/`로 시작한다(`/notes/a.md`). 드라이브의 경로는 `memory/notes/a.md` 다. 둘을 오가는 일은 이 파일의 함수가 맡는다.
 */
export const MemoryStoreFile = Schema.Struct({ path: Schema.String, size: Schema.Number, updatedAt: Schema.String });

export const MemoryStore = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    agentName: Schema.String,
    createdAt: Schema.String,
    updatedAt: Schema.String,
    files: Schema.Array(MemoryStoreFile),
});

export type MemoryStore = typeof MemoryStore.Type;

export type MemoryStoreFile = typeof MemoryStoreFile.Type;

export const listMemoryStores = async (): Promise<ReadonlyArray<MemoryStore>> => (await read(Schema.Array(MemoryStore), paths.memoryStoresApi())) ?? [];

/** 저장소 하나의 파일을 지운다. 실패하면 창구가 적은 까닭을 돌려준다 */
export const deleteMemoryFile = (id: string, drivePath: string): Promise<Sent<unknown>> => send(Schema.Unknown, paths.memoryStoreFileApi(id, drivePath), { method: "DELETE" });

/** 화면에 보이는 저장소 번호. 배포 번호에서 하이픈을 걷고 24자만 남겨 `memstore_` 를 붙인다 */
export const storeId = (id: string): string => `memstore_${id.replace(/-/g, "").slice(0, 24)}`;

/** 저장소의 드라이브 공간 */
export const storeSpace = (id: string): SpaceScope => ({ kind: "agent", instanceId: id });

/** 드라이브 경로 → 화면의 경로. `memory/a.md` → `/a.md`, 핵심 메모리 `memory/MEMORY.md` → `/MEMORY.md` */
export const viewPath = (drivePath: string): string => `/${drivePath.startsWith(`${MEMORY_FOLDER}/`) ? drivePath.slice(MEMORY_FOLDER.length + 1) : drivePath}`;

/**
 * 화면의 경로 → 드라이브 경로. `/` 로 시작하지 않거나 비었거나 `..` 조각이 있으면 `undefined` 다.
 * 맨 앞의 `/memories/` 처럼 메모리 도구가 쓰는 뿌리는 걷는다.
 */
export const drivePathOf = (typed: string): string | undefined =>
{
    const trimmed = typed.trim();

    if (!trimmed.startsWith("/") || trimmed.endsWith("/"))
    {
        return undefined;
    }

    const parts = trimmed.slice(1).split("/");

    if (parts.some((part) => part === "" || part === "." || part === ".."))
    {
        return undefined;
    }

    return `${MEMORY_FOLDER}/${parts.join("/")}`;
};

export interface TreeNode
{
    readonly name: string;
    /** 폴더면 비어 있지 않다 */
    readonly children: ReadonlyArray<TreeNode>;
    /** 파일이면 드라이브 경로 */
    readonly path?: string;
    readonly key: string;
}

interface Draft
{
    readonly name: string;
    readonly key: string;
    path?: string;
    readonly children: Map<string, Draft>;
}

const finish = (draft: Draft): TreeNode => ({
    name: draft.name,
    key: draft.key,
    ...(draft.path === undefined ? {} : { path: draft.path }),
    children: [...draft.children.values()]
        .sort((left, right) => Number(right.children.size > 0) - Number(left.children.size > 0) || left.name.localeCompare(right.name))
        .map(finish),
});

/** 파일 경로들을 폴더 나무로 만든다. 폴더가 앞, 이름순이다. 핵심 메모리는 맨 위의 파일로 선다 */
export const treeOf = (paths_: ReadonlyArray<string>): ReadonlyArray<TreeNode> =>
{
    const root: Draft = { name: "", key: "", children: new Map() };

    for (const drivePath of paths_)
    {
        const parts = viewPath(drivePath).slice(1).split("/");
        let at = root;

        parts.forEach((part, index) =>
        {
            const key = `${at.key}/${part}`;
            const next = at.children.get(part) ?? { name: part, key, children: new Map<string, Draft>() };

            if (index === parts.length - 1)
            {
                next.path = drivePath;
            }

            at.children.set(part, next);
            at = next;
        });
    }

    const nodes = finish(root).children;
    const index = nodes.find((node) => node.path === MEMORY_INDEX);

    return index === undefined ? nodes : [index, ...nodes.filter((node) => node !== index)];
};

/** 나무의 폴더 열쇠 모두(모두 펼치기) */
export const folderKeys = (nodes: ReadonlyArray<TreeNode>): ReadonlyArray<string> => nodes.flatMap((node) => (node.path === undefined && node.children.length > 0 ? [node.key, ...folderKeys(node.children)] : []));

/** 「12KB」 · 「340B」 */
export const sizeText = (bytes: number): string => (bytes >= 1024 ? `${(bytes / 1024).toFixed(bytes >= 10_240 ? 0 : 1)}KB` : `${bytes}B`);
