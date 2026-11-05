import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { emptyLedger, memoryStore, type Instance, type LedgerState, type Store } from "@os-playground/agents";
import { RecordingEntry } from "@os-playground/session";
import { Option, Schema } from "effect";

/**
 * 파일 장부. DB 없이 도는 개발용이다. 메모리 장부에 갈고리를 걸어, 바뀔 때마다 상태를 `ledger.json` 에 쓰고 사건은
 * `events/<세션 번호>.jsonl` 에 덧붙인다.
 *
 * ⚠ 한 프로세스만 쓴다고 본다. 두 서버가 같은 폴더를 쓰면 나중에 쓴 상태가 이긴다. 여럿이 쓰려면 Postgres 장부를 쓴다.
 * ⚠ 읽지 못하는 상태 파일은 빈 장부로 시작하지 않고 던진다. 조용히 비우면 지난 세션이 사라진 것처럼 보인다.
 * ⚠ 지난 모양의 장부는 읽을 때 지금 모양으로 채운다. 8단계 전의 배포에는 상태와 웹훅이 이을 곳이 없어서 활성 · 새 세션으로 본다.
 */
const decodeEntry = Schema.decodeUnknownOption(Schema.fromJsonString(RecordingEntry));

/** 파일에 적힌 장부. 8단계 전의 배포에는 상태와 웹훅이 이을 곳이 없다 */
type StoredLedger = Omit<LedgerState, "instances"> & { instances: Record<string, Omit<Instance, "status" | "hookTarget"> & Partial<Pick<Instance, "status" | "hookTarget">>> };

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
    const store = memoryStore({ ...emptyLedger(), ...loaded, instances }, {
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
