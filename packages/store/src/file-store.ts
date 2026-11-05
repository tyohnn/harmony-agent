import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { bodyMediaType, emptyLedger, memoryStore, type DriveBody, type DriveFile, type FileVersion, type Instance, type LedgerState, type Store } from "@os-playground/agents";
import { RecordingEntry } from "@os-playground/session";
import { Option, Schema } from "effect";

/**
 * 파일 장부. DB 없이 도는 개발용이다. 메모리 장부에 갈고리를 걸어, 바뀔 때마다 상태를 `ledger.json` 에 쓰고 사건은
 * `events/<세션 번호>.jsonl` 에 덧붙인다.
 *
 * ⚠ 한 프로세스만 쓴다고 본다. 두 서버가 같은 폴더를 쓰면 나중에 쓴 상태가 이긴다. 여럿이 쓰려면 Postgres 장부를 쓴다.
 * ⚠ 읽지 못하는 상태 파일은 빈 장부로 시작하지 않고 던진다. 조용히 비우면 지난 세션이 사라진 것처럼 보인다.
 * ⚠ 지난 모양의 장부는 읽을 때 지금 모양으로 채운다. 8단계 전의 배포에는 상태와 웹훅이 이을 곳이 없어서 활성 · 새 세션으로 본다.
 * ⚠ 바이트 저장소 전의 드라이브는 파일과 판에 글(`content`)을 그대로 들었다. 읽을 때 옮기기 전의 몸(`inline`)으로 읽고, 커널이 처음 읽을 때나
 *    옮기는 스크립트가 바이트 저장소로 옮긴다. 파일에는 다음 저장부터 지금 모양으로 적힌다.
 */
const decodeEntry = Schema.decodeUnknownOption(Schema.fromJsonString(RecordingEntry));

/** 바이트 저장소 전의 드라이브 파일과 판. 몸 대신 글을 들었고 파일에는 형식이 없었다 */
type StoredDriveFile = Omit<DriveFile, "body" | "mediaType" | "fileId"> & { body?: DriveBody; mediaType?: string; fileId?: string; content?: string };
type StoredFileVersion = Omit<FileVersion, "body" | "fileId"> & { body?: DriveBody | null; fileId?: string; content?: string | null };

/** 파일에 적힌 장부. 8단계 전의 배포에는 상태와 웹훅이 이을 곳이 없고, 바이트 저장소 전의 드라이브에는 몸이 없다 */
type StoredLedger = Omit<LedgerState, "instances" | "driveFiles" | "driveLog"> & {
    instances: Record<string, Omit<Instance, "status" | "hookTarget"> & Partial<Pick<Instance, "status" | "hookTarget">>>;
    driveFiles?: Record<string, Record<string, StoredDriveFile>>;
    driveLog?: Record<string, Array<StoredFileVersion>>;
};

/**
 * 번호가 없던 파일의 번호. (공간, 경로)에서 늘 같은 번호를 지어, 다음 저장 전에 다시 열어도 같은 번호로 읽힌다. 모양은 uuid 다
 */
const legacyFileId = (spaceId: string, path: string): string =>
{
    const hex = createHash("sha256").update(`${spaceId}\u0000${path}`).digest("hex");

    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

const fileBody = (row: StoredDriveFile): DriveBody => row.body ?? { kind: "inline", text: row.content ?? "" };

const versionBody = (row: StoredFileVersion): DriveBody | null => (row.body !== undefined ? row.body : typeof row.content === "string" ? { kind: "inline", text: row.content } : null);

const driveFileOf = (row: StoredDriveFile): DriveFile =>
{
    const { content: _content, ...rest } = row;

    return { ...rest, fileId: row.fileId ?? legacyFileId(row.spaceId, row.path), body: fileBody(row), mediaType: row.mediaType ?? bodyMediaType(fileBody(row), row.path) };
};

const versionOf = (row: StoredFileVersion): FileVersion =>
{
    const { content: _content, ...rest } = row;

    return { ...rest, fileId: row.fileId ?? legacyFileId(row.spaceId, row.path), body: versionBody(row) };
};

const isLedger = (value: unknown): value is StoredLedger =>
    typeof value === "object" && value !== null && "sessions" in value && "agents" in value && "memoryStores" in value;

export const fileStore = (dir: string): Store =>
{
    const eventsDir = join(dir, "events");
    const ledgerFile = join(dir, "ledger.json");
    const eventsFile = (sessionId: string): string => join(eventsDir, `${sessionId}.jsonl`);

    mkdirSync(eventsDir, { recursive: true });

    const loaded: unknown = existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, "utf8")) : emptyLedger();

    if (!isLedger(loaded))
    {
        throw new Error(`장부 파일을 읽지 못했어요: ${ledgerFile}`);
    }

    const instances = Object.fromEntries(Object.entries(loaded.instances).map(([key, row]) => [key, { ...row, status: row.status ?? "active", hookTarget: row.hookTarget ?? "new_session" }]));
    const driveFiles = Object.fromEntries(Object.entries(loaded.driveFiles ?? {}).map(([space, files]) => [space, Object.fromEntries(Object.entries(files).map(([path, row]) => [path, driveFileOf(row)]))]));
    const driveLog = Object.fromEntries(Object.entries(loaded.driveLog ?? {}).map(([space, log]) => [space, log.map(versionOf)]));
    const store = memoryStore({ ...emptyLedger(), ...loaded, instances, driveFiles, driveLog }, {
        save: (state) => writeFileSync(ledgerFile, JSON.stringify(state)),
        appendEvent: (sessionId, entry) => appendFileSync(eventsFile(sessionId), `${JSON.stringify(entry)}\n`),
        readEvents: (sessionId) => (existsSync(eventsFile(sessionId))
            ? readFileSync(eventsFile(sessionId), "utf8").split("\n").filter((line) => line !== "").flatMap((line) =>
            {
                const decoded = decodeEntry(line);

                return Option.isSome(decoded) ? [decoded.value] : [];
            })
            : []),
        removeEvents: (sessionId) => rmSync(eventsFile(sessionId), { force: true }),
    });

    return { ...store, kind: "file" };
};
