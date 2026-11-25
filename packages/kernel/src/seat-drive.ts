import { copyLabel, copyPath, DRIVE_FILE_LIMIT, mirrorFiles, pullPlan, SEAT_PATH_LIMIT, SEAT_SYNC_LIMIT, seatSlots, sharedFolder, targetOf, type HaveFile, type MirrorFile, type SeatSlot, type SpaceScope } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { rosterOf, spaceName } from "./access";
import type { KernelConfig } from "./config";
import { driveDownload, judgeDriveWrite, listSpace, readDriveBytes, writeDriveFile, type DriveCaller, type DriveWrite } from "./drive";
import { catchUpSpace, higgsPlaceOf, type HiggsPlace } from "./higgs-drive";
import { commitSeatWrites, type SeatWrite } from "./higgs-seat";
import { driveChanges, spacePath, type SavedFile } from "./drive-changes";
import { sessionPlaces } from "./memory-context";
import type { SpecDrive } from "./runner/spec";
import type { DriveChange, DrivePull, DriveSaved, FromRunner } from "./runner/wire";
import type { RunContext } from "./run";
import type { SeatPlaces } from "./seats";

/**
 * 자리의 디스크에 공간을 맞추는 서버 쪽 일(실행 구조 C-3, `docs/decisions/2026-11-06-에이전트는-자리마다의-샌드박스-안에서-실행되고-서버가-조합하고-지킨다.md` 4번).
 * 실행기가 턴 앞에 디스크의 버전을 알리면 받을 것을 답하고(`pull`), 턴 끝에 바뀐 파일을 보내면 드라이브 API 로 새 버전을 쓴다(`save`).
 * 새 버전으로 쓴 파일은 기준 버전과 견준 변경 사항(`files.changed`)으로도 낸다. 「변경 사항」 사이드 패널이 그린다(`drive-changes.ts`).
 *
 * ⚠ **읽기와 쓰기는 모두 그 세션의 자격으로 드라이브 API 를 지난다.** 맞추는 공간은 메모리의 자리(`memoryPlaces`)이고, 그 대화의 청중이 볼 수 없는
 *    공간은 목록이 비어 디스크에서 삭제된다. 바이트는 판정을 지난 서명한 주소(60초)로 실행기가 바로 받고, 서명한 주소를 주지 않는 저장소(로컬)면 연결에 싣는다.
 * ⚠ **어느 공간의 어느 경로에 쓰는지는 서버가 디스크의 자리로 정한다**(`targetOf`). 실행기가 보낸 것은 자리와 바이트와 기준 판뿐이다.
 * ⚠ **올리기는 자동이고 사람에게 묻지 않는다.** 그래서 DM 에서 승인 카드로만 쓰는 공간(`ask`)도 이 세션보다 넓은 공간으로 보고 올리지 않는다. 판정은
 *    드라이브 쓰기 그대로다(`wider` · 쓸 수 없는 공간 · 코디네이터가 아닌 에이전트의 MEMORY.md).
 * ⚠ **그사이 원본이 바뀌었으면 덮어쓰지 않고 `<이름> (<에이전트 이름> 고침).<확장자>` 로 새 파일을 업로드한다.** 그 이름도 있으면 번호를 단다.
 * ⚠ **Higgs 에 둔 공간의 파일은 파일마다 같은 판정(`judgeDriveWrite`)을 지난 뒤 공간마다 commit 하나로 올린다**(`higgs-seat.ts`). 충돌한 파일만 사본이 되고,
 *    Higgs 에 닿지 않으면 그 공간의 파일을 올리지 못했다고 알리고(`unreachable`) 턴은 그대로 끝난다. 그 파일에는 답하지 않으므로 다음 턴에 실행기가 다시 올린다.
 * ⚠ **Higgs 에 둔 공간은 받기 전에 색인을 main 에 맞춘다**(`catchUpSpace`). 서버 밖에서 Higgs 에 쓴 변경도 디스크에 온다.
 * ⚠ **턴 하나에 받기 · 올리기를 한 번씩만 답한다.** 실행기가 거듭 물어 서버가 목록 · 서명 · 쓰기를 되풀이하지 않게 한다. 받기는 `SEAT_PULL_LIMIT`, 올리기는 `SEAT_SYNC_LIMIT` 까지이고
 *    넘는 나머지 · 같은 파일의 거듭 · 너무 긴 경로는 답하지 않는다. 답하지 않은 파일은 실행기가 다음 턴에 다시 올리고, 받지 않은 파일은 다음 턴 앞에 받는다.
 */
const COPY_ATTEMPTS = 5;

type HeldReason = Extract<SessionEvent, { kind: "drive.synced" }>["held"][number]["reason"];

/** 턴 하나의 드라이브. 명세에 싣는 자리와 시스템 프롬프트의 안내, 실행기의 질문에 답하는 둘이다 */
export interface SeatDrive
{
    readonly spec: SpecDrive;
    readonly guide: string;
    readonly pull: (held: ReadonlyArray<HaveFile>) => Promise<DrivePull>;
    /** `changes` 는 새 버전으로 쓴 파일의 변경 사항이다(`drive-changes.ts`) */
    readonly save: (changes: ReadonlyArray<DriveChange>) => Promise<{ readonly answer: DriveSaved; readonly event?: Extract<SessionEvent, { kind: "drive.synced" }>; readonly changes?: Extract<SessionEvent, { kind: "files.changed" }> }>;
}

const FOLDER_NAMES: Readonly<Record<SpaceScope["kind"], string>> = { org: "공용 공간", project: "프로젝트 공간", agent: "내 공간(읽기만 한다)", dm: "이 DM 의 공간" };

/** 시스템 프롬프트에 붙이는 안내. 맞춘 폴더와 올리는 규칙이다 */
export const driveGuide = (root: string, slots: ReadonlyArray<SeatSlot>, agentName: string): string => [
    `드라이브: 이 세션에서 볼 수 있는 드라이브 공간을 ${root} 에 맞춰 두었다. 셸 · 읽기 · 고치기 도구로 바로 다룬다.`,
    ...slots.map((slot) => `- ${slot.folder}/: ${FOLDER_NAMES[slot.scope.kind]}`),
    "- shared/: 다른 공간에서 공유받은 파일. 있는 파일은 고칠 수 있지만 새 파일은 만들지 못한다",
    `턴이 끝나면 위 폴더 안에서 고친 파일과 새 파일이 드라이브에 새 버전으로 올라간다. 파일 하나는 ${DRIVE_FILE_LIMIT / 1024 / 1024}MB 까지다. ${root} 바로 아래나 다른 폴더에 둔 파일은 올라가지 않는다.`,
    `그사이 다른 사람이 고친 파일은 덮어쓰지 않고 \`보고서 (${copyLabel(agentName)}).md\` 같은 사본으로 올라간다. 더 많은 사람이 보는 공간 · 읽기만 하는 공간의 파일은 올라가지 않는다. 디스크에서 삭제한 파일은 드라이브에서 삭제되지 않고 다음 턴에 다시 받는다.`,
].join("\n");

/** 사람에게 보이는 공간의 이름. 알림의 경로 첫 마디를 이 이름으로 바꾼다(`drive.synced` 의 `spaces`) */
const labelOf = (scope: SpaceScope, name: string, shared: boolean): string =>
    scope.kind === "org" ? `공용 공간${shared ? "(공유)" : ""}` : scope.kind === "dm" ? "DM 공간" : `${name} 공간${shared ? "(공유)" : ""}`;

/** 자리의 공간과 지금 맞출 파일 모두, 그리고 폴더마다 사람에게 보이는 이름. 청중이 볼 수 없는 공간은 목록이 비어 서지 않는다 */
const mirrorOf = async (slots: ReadonlyArray<SeatSlot>, agent: { readonly id: string; readonly name: string }, by: DriveCaller, config: KernelConfig): Promise<{ readonly remote: ReadonlyArray<MirrorFile>; readonly spaces: ReadonlyArray<{ readonly folder: string; readonly name: string }> }> =>
{
    const [roster, listings] = await Promise.all([
        rosterOf(config),
        Promise.all(slots.map(async (slot) => ({ slot, entries: (await listSpace(slot.scope, by, config)) ?? [] }))),
    ]);
    const names = { projects: roster.projects, instances: [agent] };
    const shared = listings.flatMap(({ entries }) => entries.flatMap((entry) => (entry.shared === undefined ? [] : [{ folder: sharedFolder(entry.shared.owner), name: labelOf(entry.shared.owner, entry.shared.name, true) }])));
    const remote = mirrorFiles(slots, listings.map(({ slot, entries }) => ({ slot, entries: entries.map((entry) => ({ path: entry.path, version: entry.version, size: entry.size, ...(entry.shared === undefined ? {} : { shared: { owner: entry.shared.owner } }) })) })));

    return { remote, spaces: [...slots.map((slot) => ({ folder: slot.folder, name: labelOf(slot.scope, spaceName(names, slot.scope), false) })), ...new Map(shared.map((each) => [each.folder, each])).values()] };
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

/** 이번 턴에 답할 바뀐 파일들. 같은 파일은 처음 것만, 너무 긴 경로는 빼고, 파일 수 · 바이트의 상한까지다 */
const batchOf = (changes: ReadonlyArray<DriveChange>): ReadonlyArray<DriveChange> =>
{
    const seen = new Set<string>();
    const batch: Array<DriveChange> = [];
    let load = 0;

    for (const change of changes)
    {
        const carried = change.data === undefined ? 0 : Math.ceil(change.data.length * 3 / 4);

        if (seen.has(change.file) || change.file.length > SEAT_PATH_LIMIT || batch.length >= SEAT_SYNC_LIMIT.files || load + carried > SEAT_SYNC_LIMIT.bytes)
        {
            continue;
        }

        seen.add(change.file);
        load += carried;
        batch.push(change);
    }

    return batch;
};

/**
 * 세션의 턴 하나에 붙는 드라이브. 고용한 에이전트가 없는 세션이나 자리의 공간을 정하지 못하면 `undefined` 다.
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

    let pulled = false;
    let saved = false;

    const pull = async (disk: ReadonlyArray<HaveFile>): Promise<DrivePull> =>
    {
        if (pulled)
        {
            return { type: "drive.pull", put: [], remove: [] };
        }

        pulled = true;

        // ⚠ Higgs 에 둔 공간은 받기 전에 색인을 main 에 맞춘다. 다른 곳에서 Higgs 에 쓴 변경도 받는다
        for (const slot of slots)
        {
            await catchUpSpace(slot.scope, by, config);
        }

        const plan = pullPlan((await mirrorOf(slots, agent, by, config)).remote, disk);
        const put: Array<DrivePull["put"][number]> = [];

        // ⚠ 바이트를 연결에 싣는 저장소(로컬)에서 한꺼번에 읽어 메모리가 부풀지 않게 하나씩 받는다
        for (const file of plan.put)
        {
            const download = await driveDownload(file.scope, file.path, by, config, file.version);

            if (download !== undefined)
            {
                put.push({ file: file.file, version: file.version, source: download.kind === "redirect" ? { url: download.url } : { data: Buffer.from(download.bytes).toString("base64") } });
            }
        }

        return { type: "drive.pull", put, remove: [...plan.remove] };
    };

    const save: SeatDrive["save"] = async (sent) =>
    {
        if (saved)
        {
            return { answer: { type: "drive.saved", results: [] } };
        }

        saved = true;

        const changes = batchOf(sent);
        const { remote, spaces } = await mirrorOf(slots, agent, by, config);
        const results: Array<DriveSaved["results"][number]> = [];
        const uploaded: Array<string> = [];
        const copied: Array<{ readonly file: string; readonly copy: string }> = [];
        const held: Array<{ readonly file: string; readonly reason: HeldReason }> = [];
        const written: Array<SavedFile> = [];

        const hold = (file: string, reason: HeldReason): void =>
        {
            results.push({ file, outcome: "held" });
            held.push({ file, reason });
        };

        const places = new Map<string, Promise<HiggsPlace>>();
        const placeOf = (scope: SpaceScope): Promise<HiggsPlace> =>
        {
            const key = JSON.stringify(scope);
            const found = places.get(key) ?? higgsPlaceOf(scope, config);

            places.set(key, found);

            return found;
        };
        const turnWrites = new Map<string, { readonly place: HiggsPlace; readonly writes: Array<SeatWrite & { readonly before: Uint8Array | null | "unread"; readonly prefix: string }> }>();

        // ⚠ 같은 공간의 파일이 겹쳐 쓰지 않게 하나씩 올린다
        for (const change of changes)
        {
            const target = targetOf(change.file, slots, remote);

            if (target === undefined)
            {
                hold(change.file, "outside");
                continue;
            }

            // ⚠ 실행기가 적은 `size` 를 믿지 않고 싣은 바이트로도 상한을 잰다
            if (change.data === undefined || change.size > DRIVE_FILE_LIMIT || Math.ceil(change.data.length * 3 / 4) > DRIVE_FILE_LIMIT)
            {
                hold(change.file, "invalid");
                continue;
            }

            const bytes = new Uint8Array(Buffer.from(change.data, "base64"));
            // ⚠ 견줄 기준 버전은 쓰기 전에 읽는다. 읽지 못하면 견주지 않고 이름만 싣는다
            const before = change.baseVersion === 0 ? null : (await readDriveBytes(target.scope, target.path, by, config, change.baseVersion))?.bytes ?? "unread";
            const place = await placeOf(target.scope);

            // ⚠ Higgs 에 둔 공간은 판정만 하고 모아 둔다. 턴 끝에 공간마다 commit 하나로 올린다
            if (place.kind !== "native")
            {
                const judged = await judgeDriveWrite(target.scope, { path: target.path, content: bytes, baseVersion: change.baseVersion }, by, config);

                if (judged?.kind !== "judged")
                {
                    hold(change.file, heldReason(judged));
                    continue;
                }

                // ⚠ 바이트는 판정이 지은 정준 꼴(링크 파일의 `linkText`)이다. 디스크의 바이트로 덮지 않는다. 내용을 실어 판정했으니 비지 않는다
                const canonical = judged.write.bytes;

                if (canonical === null)
                {
                    hold(change.file, "invalid");
                    continue;
                }

                const group = turnWrites.get(judged.write.spaceId) ?? { place, writes: [] };

                group.writes.push({ file: change.file, write: { ...judged.write, bytes: canonical, baseVersion: change.baseVersion }, before, prefix: change.file.slice(0, change.file.length - target.path.length) });
                turnWrites.set(judged.write.spaceId, group);
                continue;
            }

            const write = await writeDriveFile(target.scope, { path: target.path, content: bytes, baseVersion: change.baseVersion }, by, config);

            // ⚠ 같은 바이트면 버전을 맞춘 목록에만 적고 알리지 않는다. 올린 것이 없다
            if (write?.kind === "written" || write?.kind === "unchanged")
            {
                results.push({ file: change.file, outcome: "written", version: write.kind === "written" ? write.version.version : change.baseVersion });

                if (write.kind === "written")
                {
                    uploaded.push(change.file);
                    written.push({ path: spacePath(change.file, spaces), before, after: bytes });
                }

                continue;
            }

            const copy = write?.kind === "conflict" ? await writeCopy(target.scope, target.path, bytes, agent.name, by, config) : undefined;

            if (copy === undefined)
            {
                hold(change.file, write?.kind === "conflict" ? "conflict" : heldReason(write));
                continue;
            }

            const copyFile = `${change.file.slice(0, change.file.length - target.path.length)}${copy}`;

            results.push({ file: change.file, outcome: "copied" });
            copied.push({ file: change.file, copy: copyFile });
            written.push({ path: spacePath(copyFile, spaces), before: null, after: bytes });
        }

        for (const [spaceId, { place, writes }] of turnWrites)
        {
            const first = writes[0]?.write;
            const outcomes = place.kind !== "higgs" || first === undefined
                ? undefined
                : await commitSeatWrites(place, spaceId, writes, { agentName: agent.name, author: first.granted.caller.author }, config).catch((error: unknown) =>
                {
                    console.error(`[kernel] 드라이브를 Higgs 에 맞추지 못했어요(${spaceId})`, error instanceof Error ? error.message : error);

                    return undefined;
                });

            if (place.kind === "unreachable")
            {
                console.error(`[kernel] 이 프로젝트의 드라이브는 Higgs 에 있는데 배포에 Higgs 가 없어요(${place.projectId})`);
            }

            for (const each of writes)
            {
                // ⚠ Higgs 에 닿지 못한 파일에는 답하지 않는다. 실행기가 맞춘 목록을 그대로 두어 다음 턴에 다시 보낸다. 알림만 낸다
                if (outcomes === undefined)
                {
                    held.push({ file: each.file, reason: "unreachable" });
                    continue;
                }

                const outcome = outcomes.find((result) => result.file === each.file) ?? { file: each.file, outcome: "held" as const, reason: "conflict" as const };

                switch (outcome.outcome)
                {
                    case "held":
                        hold(each.file, outcome.reason);
                        break;
                    case "written":
                        results.push({ file: each.file, outcome: "written", version: outcome.version });
                        if (outcome.uploaded)
                        {
                            uploaded.push(each.file);
                            written.push({ path: spacePath(each.file, spaces), before: each.before, after: each.write.bytes });
                        }
                        break;
                    case "copied":
                    {
                        const copyFile = `${each.prefix}${outcome.copy}`;

                        results.push({ file: each.file, outcome: "copied" });
                        copied.push({ file: each.file, copy: copyFile });
                        written.push({ path: spacePath(copyFile, spaces), before: null, after: each.write.bytes });
                        break;
                    }
                }
            }
        }

        const event = uploaded.length + copied.length + held.length === 0 ? undefined : { kind: "drive.synced" as const, uploaded, copied, held, spaces };
        const diff = driveChanges(written);

        return { answer: { type: "drive.saved", results }, ...(event === undefined ? {} : { event }), ...(diff === undefined ? {} : { changes: diff }) };
    };

    return { spec: { root: places.drive, manifest: places.manifest, limit: DRIVE_FILE_LIMIT, batch: SEAT_SYNC_LIMIT }, guide: driveGuide(places.drive, slots, agent.name), pull, save };
};

/**
 * 드라이브 맞추기의 질문 하나에 답한다(`real.ts` 가 실행기의 말을 받아 호출한다). 올린 것은 `drive.synced` 로 낸다. 판정이 실패하면 빈 답을 보내 실행기가 맞추기를 건너뛰게 한다
 * (받을 것 없음 · 아무것도 적히지 않음). 맞춘 목록이 그대로라 다음 턴에 다시 한다.
 */
export const driveAnswer = async (context: Pick<RunContext, "emit">, drive: SeatDrive | undefined, message: Extract<FromRunner, { type: "drive.have" | "drive.changed" }>): Promise<DrivePull | DriveSaved> =>
{
    const empty = message.type === "drive.have" ? { type: "drive.pull" as const, put: [], remove: [] } : { type: "drive.saved" as const, results: [] };

    if (drive === undefined)
    {
        console.error(`[kernel] 드라이브가 없는 턴에 실행기가 물었어요(${message.type})`);

        return empty;
    }

    try
    {
        if (message.type === "drive.have")
        {
            return await drive.pull(message.files);
        }

        const saved = await drive.save(message.files);

        if (saved.event !== undefined)
        {
            context.emit(saved.event);
        }

        if (saved.changes !== undefined)
        {
            context.emit(saved.changes);
        }

        return saved.answer;
    }
    catch (error)
    {
        console.error(`[kernel] 드라이브를 맞추지 못했어요(${message.type})`, error);

        return empty;
    }
};
