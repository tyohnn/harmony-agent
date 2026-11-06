import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { emptyLedger, memoryStore, type Instance, type LedgerState, type Store } from "@os-playground/agents";
import type { AppGrant } from "@os-playground/apps";
import { RecordingEntry } from "@os-playground/session";
import { Option, Schema } from "effect";

/**
 * 파일 장부. DB 없이 도는 개발용이다. 메모리 장부에 갈고리를 걸어, 바뀔 때마다 상태를 `ledger.json` 에 쓰고 사건은
 * `events/<세션 번호>.jsonl` 에 덧붙인다.
 *
 * ⚠ **창과 콘솔이 같은 폴더를 쓴다(7d).** 부를 때마다 `ledger.json` 이 남의 손으로 바뀌었는지(inode · 크기 · 수정 시각)를 보고, 바뀌었으면 파일에서
 *    다시 읽는다. 그래서 콘솔에서 낸 앱이 창의 스토어에 선다. 다만 두 서버가 같은 순간에 쓰면 나중에 쓴 상태가 이기고, 잠금(`lockAppCredential`)도
 *    프로세스 안에서만 지킨다. 개발용이다. 여럿이 함께 쓰려면 Postgres 장부를 쓴다.
 * ⚠ 읽지 못하는 상태 파일은 빈 장부로 시작하지 않고 던진다. 조용히 비우면 지난 세션이 사라진 것처럼 보인다.
 * ⚠ 지난 모양의 장부는 읽을 때 지금 모양으로 채운다. 8단계 전의 배포에는 상태와 웹훅이 이을 곳이 없어서 활성 · 새 세션으로 보고,
 *    7d-3 전의 동의는 대화 공유를 꺼짐으로 본다.
 */
const decodeEntry = Schema.decodeUnknownOption(Schema.fromJsonString(RecordingEntry));

/** 파일에 적힌 장부. 8단계 전의 배포에는 상태와 웹훅이 이을 곳이 없다 */
type StoredLedger = Omit<LedgerState, "instances" | "appGrants"> & {
    instances: Record<string, Omit<Instance, "status" | "hookTarget"> & Partial<Pick<Instance, "status" | "hookTarget">>>;
    /** 7d-3 전의 동의에는 대화 공유가 없다. 꺼짐으로 읽는다 */
    appGrants?: Record<string, Omit<AppGrant, "shareConversations"> & Partial<Pick<AppGrant, "shareConversations">>>;
};

const isLedger = (value: unknown): value is StoredLedger =>
    typeof value === "object" && value !== null && "sessions" in value && "agents" in value && "memoryStores" in value;

/**
 * 상태 파일의 지금 판. 없으면 `undefined` 다. 파일 시스템의 시각은 몇 밀리초 단위로 거칠어 같은 순간의 두 쓰기를 가르지 못하므로,
 * 이름을 바꿔 쓸 때마다 새로 받는 inode 와 크기를 함께 본다.
 */
const stamp = (file: string): string | undefined =>
{
    if (!existsSync(file))
    {
        return undefined;
    }

    const stat = statSync(file, { bigint: true });

    return `${stat.ino}:${stat.size}:${stat.mtimeNs}`;
};

export const fileStore = (dir: string): Store =>
{
    const eventsDir = join(dir, "events");
    const ledgerFile = join(dir, "ledger.json");
    const eventsFile = (sessionId: string): string => join(eventsDir, `${sessionId}.jsonl`);

    mkdirSync(eventsDir, { recursive: true });

    let seen = stamp(ledgerFile);

    const open = (): Store =>
    {
        const loaded: unknown = existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, "utf8")) : emptyLedger();

        if (!isLedger(loaded))
        {
            throw new Error(`장부 파일을 읽지 못했어요: ${ledgerFile}`);
        }

        const instances = Object.fromEntries(Object.entries(loaded.instances).map(([key, row]) => [key, { ...row, status: row.status ?? "active", hookTarget: row.hookTarget ?? "new_session" }]));

        const appGrants = Object.fromEntries(Object.entries(loaded.appGrants ?? {}).map(([key, row]) => [key, { ...row, shareConversations: row.shareConversations ?? false }]));

        return memoryStore({ ...emptyLedger(), ...loaded, instances, appGrants }, {
            save: (state) =>
            {
                // ⚠ 다른 서버가 쓰는 중인 파일을 반쯤 읽지 않게 옆 파일에 다 쓴 뒤 이름을 바꾼다(같은 폴더의 rename 은 한 번에 일어난다)
                const draft = `${ledgerFile}.${process.pid}.tmp`;

                writeFileSync(draft, JSON.stringify(state));
                renameSync(draft, ledgerFile);
                seen = stamp(ledgerFile);
            },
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
    };

    let store = open();

    /** 남이 상태 파일을 바꿨으면 다시 연다 */
    const current = (): Store =>
    {
        const now = stamp(ledgerFile);

        if (now !== seen)
        {
            store = open();
            seen = now;
        }

        return store;
    };

    const fresh = new Proxy(store, {
        get: (_target, key) =>
        {
            if (key === "kind")
            {
                return "file";
            }

            const target = current();
            const value: unknown = Reflect.get(target, key);

            return typeof value === "function" ? value.bind(target) : value;
        },
    });

    return fresh;
};
