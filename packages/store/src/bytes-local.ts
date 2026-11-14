import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { validObjectKey, type ByteStore } from "@os-playground/agents";

/**
 * 바이트 저장소의 로컬 어댑터. 개발 · 테스트 · e2e 의 기본이다. 객체 하나를 `<뿌리>/<키>` 파일 하나로 둔다(창은 `.sessions/bytes`).
 *
 * ⚠ 키는 도메인의 `validObjectKey` 를 지난 것만 받는다. 그래서 키로 뿌리 밖에 쓰거나 읽지 못한다.
 * ⚠ 있는 키에는 쓰지 않는다(`wx`). 버전마다 키가 달라 정상으로는 겹치지 않고, 겹치면 그 쓰기를 거절해 지난 버전을 지킨다.
 * ⚠ 서명한 주소는 없다. 창은 판정을 지난 뒤 바이트를 그대로 흘려보낸다.
 */
export const localBytes = (root: string): ByteStore =>
{
    const fileOf = (key: string): string | undefined => (validObjectKey(key) ? join(root, key) : undefined);

    return {
        kind: "local",
        put: async (key, bytes) =>
        {
            const file = fileOf(key);

            if (file === undefined)
            {
                throw new Error(`바이트 저장소가 받지 않는 키예요: ${key}`);
            }

            await mkdir(dirname(file), { recursive: true });
            await writeFile(file, bytes, { flag: "wx" });
        },
        get: async (key) =>
        {
            const file = fileOf(key);

            if (file === undefined)
            {
                return undefined;
            }

            return readFile(file).then((buffer) => new Uint8Array(buffer), (error: NodeJS.ErrnoException) =>
            {
                if (error.code === "ENOENT")
                {
                    return undefined;
                }

                throw error;
            });
        },
        remove: async (key) =>
        {
            const file = fileOf(key);

            if (file !== undefined)
            {
                await rm(file, { force: true });
            }
        },
        signedUrl: async () => undefined,
    };
};
