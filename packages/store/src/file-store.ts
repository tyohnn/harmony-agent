import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { emptyLedger, memoryStore, type LedgerState, type Store } from "@os-playground/agents";
import { RecordingEntry } from "@os-playground/session";
import { Option, Schema } from "effect";

/**
 * 파일 장부. DB 없이 도는 개발용이다. 메모리 장부에 갈고리를 걸어, 바뀔 때마다 상태를 `ledger.json` 에 쓰고 사건은
 * `events/<세션 번호>.jsonl` 에 덧붙인다.
 *
 * ⚠ 한 프로세스만 쓴다고 본다. 두 서버가 같은 폴더를 쓰면 나중에 쓴 상태가 이긴다. 여럿이 쓰려면 Postgres 장부를 쓴다.
 * ⚠ 읽지 못하는 상태 파일은 빈 장부로 시작하지 않고 던진다. 조용히 비우면 지난 세션이 사라진 것처럼 보인다.
 */
const decodeEntry = Schema.decodeUnknownOption(Schema.fromJsonString(RecordingEntry));

const isLedger = (value: unknown): value is LedgerState =>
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

    const store = memoryStore({ ...emptyLedger(), ...loaded }, {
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
