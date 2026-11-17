import { sameScope, validDrivePath, type SpaceScope } from "./drive";
import { MEMORY_ROOT, type MemoryPlace } from "./memory-folder";

/**
 * 자리의 디스크에 공간을 통째로 맞추는 규칙(실행 구조 C-3, `docs/decisions/2026-11-06-에이전트는-자리마다의-샌드박스-안에서-실행되고-서버가-조합하고-지킨다.md` 4번).
 *
 * ⚠ **맞추는 공간은 메모리의 위치와 같다**(`memoryPlaces`). 프로젝트 채널은 프로젝트 → 이 에이전트가 속한 참여 팀 → 에이전트, 팀 채널은 팀 → 에이전트,
 *    DM 은 에이전트 → DM 공간이다. 폴더 이름도 메모리 도구의 위치 이름을 따른다(`/memories/project` 는 드라이브 뿌리의 `project/`).
 * ⚠ **공유받은 파일은 주인 공간마다 `shared/` 아래에 둔다**(`sharedFolder`). 파일의 주소가 (주인 공간, 경로)라서 받은 공간의 파일과 경로가 겹쳐도
 *    따로 선다. 주인 공간도 이 자리에 맞추는 공간이면 한 번만 넣는다.
 * ⚠ **디스크의 파일이 어느 공간의 어느 경로인지는 서버가 이 규칙으로 정한다**(`targetOf`). 실행기가 적어 둔 것(맞춘 목록)을 믿지 않는다. 실행기 안의
 *    모델이 그 목록을 고칠 수 있기 때문이다.
 * ⚠ 판정(누가 읽고 쓰는지 · 지금 세션보다 넓은지)은 여기에 없다. 받기는 그 세션의 자격으로 드라이브 API 의 목록을, 올리기는 드라이브 쓰기를 지난다.
 */

/** 자리의 디스크에 맞추는 공간 하나. `folder` 는 드라이브 뿌리 아래의 폴더다(`project` · `team/<슬러그>` · `agent` · `dm`) */
export interface SeatSlot
{
    readonly scope: SpaceScope;
    readonly folder: string;
}

/**
 * 턴 하나에 올리는 상한. 파일 수와 바이트를 넘는 나머지는 다음 턴에 올린다. 실행기가 이만큼만 올리고, 서버도 넘는 것은 답하지 않는다.
 * 경로가 `SEAT_PATH_LIMIT` 를 넘는 파일은 업로드하지도 알리지도 않는다.
 */
export const SEAT_SYNC_LIMIT = { files: 100, bytes: 32 * 1024 * 1024 } as const;

export const SEAT_PATH_LIMIT = 1024;

/** 턴 하나 앞에 받는 상한. 넘는 나머지는 다음 턴 앞에 받는다. 공간이 아주 커도 한 턴의 다운로드하기와 디스크 쓰기가 끝없이 늘지 않게 한다 */
export const SEAT_PULL_LIMIT = { files: 200, bytes: 128 * 1024 * 1024 } as const;

/** 공유받은 파일을 두는 폴더의 뿌리 */
export const SHARED_FOLDER = "shared";

export const seatSlots = (places: ReadonlyArray<MemoryPlace>): ReadonlyArray<SeatSlot> =>
    places.map((place) => ({ scope: place.space, folder: place.root.slice(`${MEMORY_ROOT}/`.length) }));

/**
 * 자리의 이름(`runner/host.ts` 의 `seatKey`)을 디스크의 폴더로 옮긴다. 콜론은 하이픈이 된다(윈도의 경로에 쓰지 못한다). 밖으로 나가거나 절대 경로인 이름은
 * `undefined` 다.
 */
export const seatFolder = (seat: string): string | undefined =>
{
    const parts = seat.split("/");

    if (seat.includes("\\") || parts.some((part) => part === "" || part === "." || part === ".."))
    {
        return undefined;
    }

    return parts.map((part) => part.replaceAll(":", "-")).join("/");
};

/** 공유받은 파일의 주인 공간이 서는 폴더. 팀은 슬러그(없으면 번호), 나머지는 종류와 번호다 */
export const sharedFolder = (owner: SpaceScope, teams: ReadonlyArray<{ readonly id: string; readonly slug: string }>): string =>
{
    switch (owner.kind)
    {
        case "org":
            return `${SHARED_FOLDER}/org`;
        case "team":
            return `${SHARED_FOLDER}/team-${teams.find((team) => team.id === owner.teamId)?.slug ?? owner.teamId}`;
        case "project":
            return `${SHARED_FOLDER}/project-${owner.projectId}`;
        case "agent":
            return `${SHARED_FOLDER}/agent-${owner.instanceId}`;
        case "dm":
            return `${SHARED_FOLDER}/dm-${owner.instanceId}-${owner.userId}`;
    }
};

/** 디스크에 맞출 파일 하나: 드라이브 뿌리 아래의 위치(`file`)와 드라이브의 주소(공간 · 경로)와 버전 */
export interface MirrorFile
{
    readonly file: string;
    readonly scope: SpaceScope;
    readonly path: string;
    readonly version: number;
    /** 바이트 수. 받기의 상한(`SEAT_PULL_LIMIT`)을 확인한다 */
    readonly size?: number;
}

/** 공간 하나를 읽은 목록. 공유받은 줄에는 주인 공간이 붙는다 */
export interface SlotListing
{
    readonly slot: SeatSlot;
    readonly entries: ReadonlyArray<{ readonly path: string; readonly version: number; readonly size?: number; readonly shared?: { readonly owner: SpaceScope } }>;
}

/** 자리의 디스크에 맞출 파일 모두. 공간의 차례대로, 공유받은 파일은 처음 나온 위치에 한 번만 선다 */
export const mirrorFiles = (slots: ReadonlyArray<SeatSlot>, listings: ReadonlyArray<SlotListing>, teams: ReadonlyArray<{ readonly id: string; readonly slug: string }>): ReadonlyArray<MirrorFile> =>
{
    const seen = new Set<string>();
    const mirrored: Array<MirrorFile> = [];

    for (const { slot, entries } of listings)
    {
        for (const entry of entries)
        {
            const owner = entry.shared?.owner;

            if (!validDrivePath(entry.path) || (owner !== undefined && slots.some((each) => sameScope(each.scope, owner))))
            {
                continue;
            }

            const file = `${owner === undefined ? slot.folder : sharedFolder(owner, teams)}/${entry.path}`;

            if (!seen.has(file))
            {
                seen.add(file);
                mirrored.push({ file, scope: owner ?? slot.scope, path: entry.path, version: entry.version, ...(entry.size === undefined ? {} : { size: entry.size }) });
            }
        }
    }

    return mirrored;
};

/** 디스크에 있다고 실행기가 알린 파일 하나. 버전 0 은 아직 올리지 않은 새 파일이다 */
export interface HaveFile
{
    readonly file: string;
    readonly version: number;
}

/**
 * 턴 앞에 받을 것과 삭제할 것. 버전이 다르거나 디스크에 없는 파일만 받는다. 드라이브에서 사라진 파일(삭제했거나 이 자리에서 더 보이지 않는다)은 삭제한다.
 * 아직 올리지 않은 새 파일(버전 0)은 그대로 둔다. 받을 것은 `limit` 의 파일 수와 바이트까지이고, 나머지는 다음 턴 앞에 받는다.
 */
export const pullPlan = (remote: ReadonlyArray<MirrorFile>, disk: ReadonlyArray<HaveFile>, limit: { readonly files: number; readonly bytes: number } = SEAT_PULL_LIMIT): { readonly put: ReadonlyArray<MirrorFile>; readonly remove: ReadonlyArray<string> } =>
{
    const have = new Map(disk.map((each) => [each.file, each.version]));
    const present = new Set(remote.map((each) => each.file));
    const put: Array<MirrorFile> = [];
    let load = 0;

    for (const each of remote)
    {
        if (have.get(each.file) === each.version || put.length >= limit.files || load + (each.size ?? 0) > limit.bytes)
        {
            continue;
        }

        load += each.size ?? 0;
        put.push(each);
    }

    return {
        put,
        remove: disk.filter((each) => each.version > 0 && !present.has(each.file)).map((each) => each.file),
    };
};

/**
 * 디스크의 파일 하나가 가리키는 드라이브의 위치. 맞춘 파일이면 받은 위치이고, 새 파일이면 그 폴더의 공간이다. 공유받은 폴더에 새로 둔 파일 · 맞추지 않는
 * 폴더 · 드라이브의 규칙을 벗어나는 경로는 `undefined` 다(올리지 않고 알린다).
 */
export const targetOf = (file: string, slots: ReadonlyArray<SeatSlot>, remote: ReadonlyArray<MirrorFile>): { readonly scope: SpaceScope; readonly path: string } | undefined =>
{
    const mirrored = remote.find((each) => each.file === file);

    if (mirrored !== undefined)
    {
        return { scope: mirrored.scope, path: mirrored.path };
    }

    const slot = slots.find((each) => file.startsWith(`${each.folder}/`));
    const path = slot === undefined ? undefined : file.slice(slot.folder.length + 1);

    return slot === undefined || path === undefined || !validDrivePath(path) ? undefined : { scope: slot.scope, path };
};

/** 사본 이름에 넣는 에이전트 이름. 경로의 기호와 제어 문자를 없애고, 비면 「에이전트」다 */
const agentLabel = (name: string): string =>
{
    const bare = [...name].filter((char) => char !== "/" && char !== "\\" && (char.codePointAt(0) ?? 0) >= 0x20).join("").trim();

    return bare === "" ? "에이전트" : bare;
};

/** 사본 이름의 괄호 안: `<에이전트 이름> 수정`. 같은 사본이 이미 있으면 번호(2부터)를 단다. 시스템 프롬프트의 안내도 이 텍스트를 쓴다 */
export const copyLabel = (agentName: string, attempt = 1): string => `${agentLabel(agentName)} 수정${attempt > 1 ? ` ${attempt}` : ""}`;

/**
 * 그사이 원본이 바뀌었을 때 올리는 사본의 경로: `<이름> (<에이전트 이름> 수정).<확장자>`. 같은 사본이 이미 있으면 번호(2부터)를 단다. 점으로 시작하는
 * 이름(`.env`)과 확장자 없는 이름은 끝에 붙인다.
 */
export const copyPath = (path: string, agentName: string, attempt = 1): string =>
{
    const cut = path.lastIndexOf("/");
    const folder = cut < 0 ? "" : path.slice(0, cut + 1);
    const name = path.slice(cut + 1);
    const dot = name.lastIndexOf(".");
    const [stem, extension] = dot <= 0 ? [name, ""] : [name.slice(0, dot), name.slice(dot)];

    return `${folder}${stem} (${copyLabel(agentName, attempt)})${extension}`;
};
