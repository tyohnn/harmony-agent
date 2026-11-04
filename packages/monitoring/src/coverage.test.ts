import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * 빠뜨리지 않기. 감시 장치는 붙인 자리에서만 일하므로, 새 앱이나 새 cron 이 서는 날 붙이는 것을 잊으면 그 자리만 다시
 * 조용해진다. 그래서 저장소의 앱과 vercel.json 을 직접 읽어 대조한다.
 *
 * ⚠ 이 검사는 패키지 밖의 파일을 읽는다. 읽는 자리는 이 패키지의 `turbo.json` 에 inputs 로 적혀 있다.
 */
const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../..");
const appsDir = join(repoRoot, "apps");

/** 서버에서 오류 추적을 세우는 앱 */
const SERVER = ["web", "agent"];

/** 그 가운데 사람이 브라우저로 보는 화면이 있는 앱 */
const BROWSER = ["web", "agent"];

/** 세우지 않는 앱과 그 까닭. 새 앱이 Next 가 아니면 여기에 까닭을 적는다 */
const EXCLUDED: Record<string, string> = {};

const read = (path: string): string => readFileSync(path, "utf8");

const apps = readdirSync(appsDir).filter((name) => existsSync(join(appsDir, name, "package.json")));

describe("감시 장치를 빠뜨리지 않는다", () =>
{
    it("vercel.json 의 crons 마다 그 창구가 모니터를 지난다", () =>
    {
        const unmonitored: Array<string> = [];
        const misnamed: Array<string> = [];

        for (const app of apps)
        {
            const config = join(appsDir, app, "vercel.json");

            if (!existsSync(config))
            {
                continue;
            }

            const crons = (JSON.parse(read(config)) as { crons?: Array<{ path: string }> }).crons ?? [];
            const wrapper = join(appsDir, app, "src", "lib", "monitoredCron.ts");

            if (crons.length > 0 && (!existsSync(wrapper) || !read(wrapper).includes(`cronMonitorFor("${app}", vercel)`)))
            {
                misnamed.push(app);
            }

            for (const { path } of crons)
            {
                const route = join(appsDir, app, "src", "app", ...path.split("/").filter(Boolean), "route.ts");

                if (!existsSync(route) || !read(route).includes(`monitoredCron("${path}"`))
                {
                    unmonitored.push(`${app} ${path}`);
                }
            }
        }

        assert.deepEqual(unmonitored, []);
        assert.deepEqual(misnamed, [], "모니터 이름의 앞머리가 앱 폴더 이름과 같아야 한다. 베껴 온 앱 이름이면 모니터가 섞인다");
        // cron 을 가진 모듈(결제)을 걷은 저장소는 cron 이 없다. 그때는 앱을 읽었는지만 본다
        assert.isAtLeast(apps.length, SERVER.length);
    });

    it("사람이 보는 앱마다 서버와 브라우저 양쪽에서 오류 추적을 세운다", () =>
    {
        const unknown = apps.filter((app) => !SERVER.includes(app) && EXCLUDED[app] === undefined);

        assert.deepEqual(unknown, [], "새 앱은 SERVER 에 넣거나 EXCLUDED 에 까닭을 적는다");

        for (const app of SERVER)
        {
            const server = read(join(appsDir, app, "src", "instrumentation.ts"));

            assert.include(server, `registerServer("${app}")`, app);
            assert.include(server, `export { onRequestError } from "@os-playground/monitoring/server"`, app);
        }

        for (const app of BROWSER)
        {
            const browser = read(join(appsDir, app, "src", "instrumentation-client.ts"));

            assert.include(browser, `registerBrowser("${app}")`, app);
        }
    });
});
