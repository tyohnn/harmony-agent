/**
 * `npm run record` 의 판정과 파일 일(2026-11-09, `docs/decisions/2026-11-09-녹화는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-실행한다.md`).
 * 시나리오의 모양과 지문은 도메인(`@os-playground/session` 의 `tape.ts`)이 정하고, 여기서는 그 결과를 받아 판정하고 파일을 바꾼다.
 *
 * ⚠ **뜨기가 끝나야 테이프를 갈아 끼운다**(`replaceTape`). 도중에 멈추거나 비용 상한을 넘으면 옛 테이프가 그대로 남는다.
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** 한 번 녹화하는 데 쓰는 비용의 기본 상한(달러) */
export const DEFAULT_BUDGET_USD = 1;

/** 명령줄을 읽는다. `--check` 거나 시나리오 이름 하나, 그리고 `--budget <달러>` */
export const parseRecordArgs = (argv) =>
{
    const budgetAt = argv.indexOf("--budget");
    const budget = budgetAt < 0 ? DEFAULT_BUDGET_USD : Number(argv[budgetAt + 1]);

    if (!Number.isFinite(budget) || budget <= 0)
    {
        throw new Error("--budget 에는 0 보다 큰 달러를 넘깁니다(예: --budget 0.5)");
    }

    const rest = argv.filter((arg, index) => arg !== "--budget" && (budgetAt < 0 || index !== budgetAt + 1));

    if (rest.includes("--check"))
    {
        return { check: true, budget };
    }

    if (rest.length !== 1 || !/^[a-z0-9][a-z0-9-]*$/.test(rest[0]))
    {
        throw new Error("시나리오 이름 하나를 넘깁니다(예: npm run record -- readme-typo). 낡은 테이프를 보려면 --check");
    }

    return { check: false, name: rest[0], budget };
};

/** 말에 붙일 파일의 형식. 시나리오가 붙이는 것은 그림이라 확장자로 선택하고, 모르는 확장자는 바이트 그대로(`application/octet-stream`) 보낸다 */
export const mediaTypeOf = (name) => ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" })[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? "application/octet-stream";

/** 지금까지 쓴 비용이 상한을 넘었는가 */
export const overBudget = (costUsd, budget) => costUsd > budget;

/** 테이프 파일의 내용: 헤더 한 줄과 녹화한 호출들 */
export const composeTape = (header, callsText) => [JSON.stringify(header), ...callsText.split("\n").filter((line) => line.trim() !== "")].join("\n") + "\n";

/**
 * 녹화한 결과로 테이프를 갈아 끼운다. 끝나지 않았으면(`ok: false`) 아무것도 바꾸지 않는다. 새 내용을 옆 파일에 먼저 쓰고 이름을 바꿔 반쯤 쓴 테이프가 남지 않게 한다
 */
export const replaceTape = (dir, result) =>
{
    if (!result.ok)
    {
        return false;
    }

    const next = join(dir, "tape.next.jsonl");

    writeFileSync(next, composeTape(result.header, result.callsText));
    renameSync(next, join(dir, "tape.jsonl"));

    return true;
};

/**
 * 낡은 테이프. 시나리오마다 `hashOf(시나리오 내용)` 과 테이프 헤더의 지문을 비교한다. 시나리오를 읽지 못하면(`hashOf` 가 `undefined`) 그 이름을 「읽지 못함」으로 알린다
 */
export const staleTapes = (recordingsDir, hashOf) =>
{
    if (!existsSync(recordingsDir))
    {
        return [];
    }

    return readdirSync(recordingsDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(join(recordingsDir, entry.name, "scenario.json")))
        .flatMap((entry) =>
        {
            const dir = join(recordingsDir, entry.name);
            const hash = hashOf(readFileSync(join(dir, "scenario.json"), "utf8"));

            if (hash === undefined)
            {
                return [{ name: entry.name, reason: "시나리오를 읽지 못함" }];
            }

            const tapePath = join(dir, "tape.jsonl");

            if (!existsSync(tapePath))
            {
                return [{ name: entry.name, reason: "테이프 없음" }];
            }

            const header = (() =>
            {
                try
                {
                    return JSON.parse(readFileSync(tapePath, "utf8").split("\n")[0] ?? "");
                }
                catch
                {
                    return undefined;
                }
            })();

            return header?.scenarioHash === hash ? [] : [{ name: entry.name, reason: "시나리오가 바뀜" }];
        });
};

/** 세션들의 모양. 상태 · 말 수 · 고친 때가 하나라도 바뀌면 달라지고, 턴과는 상관없다 */
export const sessionsSignature = (sessions) => sessions.map((session) => `${session.id}:${session.status}:${session.said}:${session.updatedAt}`).sort().join("|");

/**
 * 팀 채널을 녹화할 때 다음 단계로 넘어가도 되는가(2026-11-10). 조직의 세션 가운데 실행되는 턴(`running`)나 승인을 기다리는 턴(`waiting`)이 없고,
 * 세션들의 모양이 `quietMs` 동안 그대로여야 한다. 스레드가 끝나면 코디네이터의 채널 세션이 뒤늦게 깨어나기 때문이다
 */
export const settled = ({ sessions, quietSince, now, quietMs }) =>
    sessions.every((session) => session.status !== "running" && session.status !== "waiting") && now - quietSince >= quietMs;
