/**
 * e2e 가 남긴 스크린숏을 보고서에 넣을 만큼 선택한다. Playwright 는 검사마다 `test-results/<검사 이름>/` 에 사진을 남기고,
 * pr:check 가 e2e 를 실행할 때는 `PR_CHECK_SHOTS=1` 이라 통과한 검사의 마지막 화면도 남는다(각 앱의 `playwright.config.ts`).
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** 보고서 한 장에 넣는 사진의 수다. 사진은 보고서 안에 그대로 들어가므로 이보다 많으면 보고서가 너무 무거워진다 */
export const SHOT_LIMIT = 24;

/**
 * 넣을 사진을 선택한다. 실패한 검사의 사진이 먼저 오고, 그다음은 앱과 검사 이름 차례다. 한 검사에 사진이 여럿이면 마지막 것 하나다
 *
 * @param {{ app: string, path: string }[]} files 앱 이름과 `test-results` 안의 상대 경로
 */
export const pickShots = (files, limit = SHOT_LIMIT) =>
{
    const byTest = new Map();

    for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true })))
    {
        const test = file.path.split("/")[0];

        byTest.set(`${file.app}/${test}`, { ...file, test, failed: /test-failed-\d+\.png$/.test(file.path) });
    }

    return [...byTest.values()]
        .sort((a, b) => Number(b.failed) - Number(a.failed) || a.app.localeCompare(b.app) || a.test.localeCompare(b.test))
        .slice(0, limit)
        .map((shot) => ({ ...shot, caption: `${shot.app} · ${shot.test}` }));
};

const pngs = (dir) =>
{
    if (!existsSync(dir))
    {
        return [];
    }

    return readdirSync(dir, { recursive: true })
        .map(String)
        .filter((path) => path.endsWith(".png") && statSync(join(dir, path)).isFile());
};

/**
 * 앱마다 `test-results` 를 읽어 보고서에 넣을 사진을 data URI 로 돌려준다
 *
 * @param {string} root 저장소의 뿌리
 * @param {Record<string, { dir: string }>} apps e2e 가 있는 앱(config.e2e.apps)
 */
export const collectShots = (root, apps) =>
{
    const files = Object.entries(apps).flatMap(([name, app]) =>
    {
        const dir = join(root, app.dir, "test-results");
        const short = name.split("/").pop();

        return pngs(dir).map((path) => ({ app: short, path, dir }));
    });

    return pickShots(files).map((shot) => ({
        caption: shot.caption,
        failed: shot.failed,
        src: `data:image/png;base64,${readFileSync(join(shot.dir, shot.path)).toString("base64")}`,
    }));
};
