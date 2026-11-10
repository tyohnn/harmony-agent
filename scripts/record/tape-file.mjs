/**
 * `npm run record` 의 판정과 파일 일(2026-11-09, `docs/decisions/2026-11-09-녹취는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-돌린다.md`).
 * 시나리오의 모양과 지문은 도메인(`@os-playground/session` 의 `tape.ts`)이 정하고, 여기서는 그 결과를 받아 판정하고 파일을 바꾼다.
 *
 * ⚠ **뜨기가 끝나야 테이프를 갈아 끼운다**(`replaceTape`). 도중에 멈추거나 비용 상한을 넘으면 옛 테이프가 그대로 남는다.
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** 한 번 뜨는 데 쓰는 비용의 기본 상한(달러) */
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

/** 말에 붙일 파일의 형식. 시나리오가 붙이는 것은 그림이라 확장자로 고르고, 모르는 확장자는 바이트 그대로(`application/octet-stream`) 보낸다 */
export const mediaTypeOf = (name) => ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" })[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? "application/octet-stream";

/** 지금까지 쓴 비용이 상한을 넘었는가 */
export const overBudget = (costUsd, budget) => costUsd > budget;

/** 테이프 파일의 글: 머리 한 줄과 뜬 호출들 */
export const composeTape = (header, callsText) => [JSON.stringify(header), ...callsText.split("\n").filter((line) => line.trim() !== "")].join("\n") + "\n";

/**
 * 뜬 결과로 테이프를 갈아 끼운다. 끝나지 않았으면(`ok: false`) 아무것도 바꾸지 않는다. 새 글을 옆 파일에 먼저 쓰고 이름을 바꿔 반쯤 쓴 테이프가 남지 않게 한다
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
 * 낡은 테이프. 시나리오마다 `hashOf(시나리오 글)` 과 테이프 머리의 지문을 견준다. 시나리오를 읽지 못하면(`hashOf` 가 `undefined`) 그 이름을 「읽지 못함」으로 알린다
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
