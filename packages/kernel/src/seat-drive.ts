import { copyPath, DRIVE_FILE_LIMIT, mirrorFiles, pullPlan, seatSlots, targetOf, type HeldFile, type MirrorFile, type SeatSlot, type SpaceScope } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { rosterOf } from "./access";
import type { KernelConfig } from "./config";
import { driveDownload, listSpace, writeDriveFile, type DriveCaller, type DriveWrite } from "./drive";
import { sessionPlaces } from "./memory-context";
import type { SpecDrive } from "./runner/spec";
import type { DriveChange, DrivePull, DriveSaved } from "./runner/wire";
import type { SeatPlaces } from "./seats";

/**
 * 자리의 디스크에 공간을 맞추는 서버 쪽 일(실행 구조 C-3, `docs/decisions/2026-11-06-에이전트는-자리마다의-샌드박스-안에서-돌고-서버가-조합하고-지킨다.md` 4번).
 * 실행기가 차례 앞에 디스크의 판을 알리면 받을 것을 답하고(`pull`), 차례 끝에 바뀐 파일을 보내면 드라이브 API 로 새 판을 쓴다(`save`).
 *
 * ⚠ **읽기와 쓰기는 모두 그 세션의 자격으로 드라이브 API 를 지난다.** 맞추는 공간은 메모리의 자리(`memoryPlaces`)이고, 그 대화의 청중이 볼 수 없는
 *    공간은 목록이 비어 디스크에서 지워진다. 바이트는 판정을 지난 서명한 주소(60초)로 실행기가 바로 받고, 서명한 주소를 주지 않는 저장소(로컬)면 연결에 싣는다.
 * ⚠ **어느 공간의 어느 경로에 쓰는지는 서버가 디스크의 자리로 정한다**(`targetOf`). 실행기가 보낸 것은 자리와 바이트와 기준 판뿐이다.
 * ⚠ **올리기는 자동이고 사람에게 묻지 않는다.** 그래서 DM 에서 승인 카드로만 쓰는 공간(`ask`)도 이 대화보다 넓은 공간으로 보고 올리지 않는다. 판정은
 *    드라이브 쓰기 그대로다(`wider` · 쓸 수 없는 공간 · 코디네이터가 아닌 에이전트의 MEMORY.md).
 * ⚠ **그사이 원본이 바뀌었으면 덮어쓰지 않고 `<이름> (<에이전트 이름> 고침).<확장자>` 로 새 파일을 올린다.** 그 이름도 있으면 번호를 단다.
 */
const COPY_ATTEMPTS = 5;

type HeldReason = Extract<SessionEvent, { kind: "drive.synced" }>["held"][number]["reason"];

/** 차례 하나의 드라이브. 명세에 싣는 자리와 시스템 프롬프트의 안내, 실행기의 물음에 답하는 둘이다 */
export interface SeatDrive
{
    readonly spec: SpecDrive;
    readonly guide: string;
    readonly pull: (held: ReadonlyArray<HeldFile>) => Promise<DrivePull>;
    readonly save: (changes: ReadonlyArray<DriveChange>) => Promise<{ readonly answer: DriveSaved; readonly event?: Extract<SessionEvent, { kind: "drive.synced" }> }>;
}

const FOLDER_NAMES: Readonly<Record<SpaceScope["kind"], string>> = { org: "공용 공간", team: "팀 공간", project: "프로젝트 공간", agent: "내 공간(읽기만 한다)", dm: "이 DM 의 공간" };

/** 시스템 프롬프트에 붙이는 안내. 맞춘 폴더와 올리는 규칙이다 */
export const driveGuide = (root: string, slots: ReadonlyArray<SeatSlot>): string => [
    `드라이브: 이 대화에서 볼 수 있는 드라이브 공간을 ${root} 에 맞춰 두었다. 셸 · 읽기 · 고치기 도구로 바로 다룬다.`,
    ...slots.map((slot) => `- ${slot.folder}/: ${FOLDER_NAMES[slot.scope.kind]}`),
    "- shared/: 다른 공간에서 공유받은 파일",
    "차례가 끝나면 고친 파일과 새 파일이 드라이브에 새 판으로 올라간다. 그사이 다른 사람이 고친 파일은 「(이름 고침)」 사본으로 올라가고, 이 대화보다 보는 사람이 많은 공간 · 쓸 수 없는 공간의 파일은 올라가지 않는다. 디스크에서 지운 파일은 드라이브에서 지워지지 않고 다음 차례에 다시 받는다.",
].join("\n");

/** 자리의 공간과 지금 맞출 파일 모두. 청중이 볼 수 없는 공간은 목록이 비어 서지 않는다 */
const mirrorOf = async (slots: ReadonlyArray<SeatSlot>, by: DriveCaller, config: KernelConfig): Promise<ReadonlyArray<MirrorFile>> =>
{
    const [roster, listings] = await Promise.all([
        rosterOf(config),
        Promise.all(slots.map(async (slot) => ({ slot, entries: ((await listSpace(slot.scope, by, config)) ?? []).map((entry) => ({ path: entry.path, version: entry.version, ...(entry.shared === undefined ? {} : { shared: { owner: entry.shared.owner } }) })) }))),
    ]);

    return mirrorFiles(slots, listings, roster.teams);
};

const heldReason = (write: DriveWrite | undefined): HeldReason =>
    write?.kind === "denied" && write.wider === true ? "wider" : write?.kind === "invalid" ? "invalid" : "readonly";

/** 그사이 원본이 바뀐 파일을 사본으로 올린다. 올린 사본의 경로, 올리지 못했으면 `undefined` 다 */
const writeCopy = async (scope: SpaceScope, path: string, bytes: Uint8Array, agentName: string, by: DriveCaller, config: KernelConfig): Promise<string | undefined> =>
{
    for (let attempt = 1; attempt <= COPY_ATTEMPTS; attempt += 1)
    {
        const copy = copyPath(path, agentName, attempt);
        const written = await writeDriveFile(scope, { path: copy, content: bytes, baseVersion: 0 }, by, config);

        if (written?.kind === "written")
        {
            return copy;
        }

        if (written?.kind !== "conflict")
        {
            return undefined;
        }
    }

    return undefined;
};

/**
 * 세션의 차례 하나에 붙는 드라이브. 배포가 없는 세션이나 자리의 공간을 정하지 못하면 `undefined` 다.
 */
export const seatDrive = async (sessionId: string, agent: { readonly id: string; readonly name: string }, places: SeatPlaces, config: KernelConfig): Promise<SeatDrive | undefined> =>
{
    const found = await sessionPlaces(sessionId, agent.id, config);

    if (found === undefined)
    {
        return undefined;
    }

    const slots = seatSlots(found.places);
    const by: DriveCaller = { type: "session_actor", sessionId };

    const pull = async (held: ReadonlyArray<HeldFile>): Promise<DrivePull> =>
    {
        const plan = pullPlan(await mirrorOf(slots, by, config), held);
        const put = await Promise.all(plan.put.map(async (file) =>
        {
            const download = await driveDownload(file.scope, file.path, by, config, file.version);

            if (download === undefined)
            {
                return [];
            }

            return [{ file: file.file, version: file.version, source: download.kind === "redirect" ? { url: download.url } : { data: Buffer.from(download.bytes).toString("base64") } }];
        }));

        return { type: "drive.pull", put: put.flat(), remove: [...plan.remove] };
    };

    const save: SeatDrive["save"] = async (changes) =>
    {
        const remote = await mirrorOf(slots, by, config);
        const results: Array<DriveSaved["results"][number]> = [];
        const uploaded: Array<string> = [];
        const copied: Array<{ readonly file: string; readonly copy: string }> = [];
        const held: Array<{ readonly file: string; readonly reason: HeldReason }> = [];

        const hold = (file: string, reason: HeldReason): void =>
        {
            results.push({ file, outcome: "held" });
            held.push({ file, reason });
        };

        // ⚠ 같은 공간의 파일이 겹쳐 쓰지 않게 하나씩 올린다
        for (const change of changes)
        {
            const target = targetOf(change.file, slots, remote);

            if (target === undefined)
            {
                hold(change.file, "outside");
                continue;
            }

            if (change.data === undefined || change.size > DRIVE_FILE_LIMIT)
            {
                hold(change.file, "invalid");
                continue;
            }

            const bytes = new Uint8Array(Buffer.from(change.data, "base64"));
            const written = await writeDriveFile(target.scope, { path: target.path, content: bytes, baseVersion: change.baseVersion }, by, config);

            if (written?.kind === "written" || written?.kind === "unchanged")
            {
                results.push({ file: change.file, outcome: "written", version: written.kind === "written" ? written.version.version : change.baseVersion });
                uploaded.push(change.file);
                continue;
            }

            const copy = written?.kind === "conflict" ? await writeCopy(target.scope, target.path, bytes, agent.name, by, config) : undefined;

            if (copy === undefined)
            {
                hold(change.file, heldReason(written));
                continue;
            }

            results.push({ file: change.file, outcome: "copied" });
            copied.push({ file: change.file, copy: `${change.file.slice(0, change.file.length - target.path.length)}${copy}` });
        }

        const event = uploaded.length + copied.length + held.length === 0 ? undefined : { kind: "drive.synced" as const, uploaded, copied, held };

        return { answer: { type: "drive.saved", results }, ...(event === undefined ? {} : { event }) };
    };

    return { spec: { root: places.drive, manifest: places.manifest, limit: DRIVE_FILE_LIMIT }, guide: driveGuide(places.drive, slots), pull, save };
};
