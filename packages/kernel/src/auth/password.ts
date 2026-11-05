import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/**
 * 로컬 어댑터의 비밀번호 해시. scrypt 이고 모양은 `scrypt$N$r$p$소금$해시`(소금과 해시는 base64url)다.
 *
 * ⚠ 견줄 때는 해시에 적힌 N · r · p 로 다시 셈한다. 나중에 값을 올려도 옛 해시가 그대로 맞는다.
 * ⚠ 모양이 틀린 해시는 던지지 않고 맞지 않음으로 답한다.
 */
const N = 16384;
const R = 8;
const P = 1;
const KEY_LENGTH = 32;

const derive = async (password: string, salt: Buffer, cost: { readonly n: number; readonly r: number; readonly p: number }): Promise<Buffer> =>
    new Promise((resolve, reject) =>
    {
        scrypt(password.normalize("NFC"), salt, KEY_LENGTH, { N: cost.n, r: cost.r, p: cost.p, maxmem: 64 * 1024 * 1024 }, (error, key) =>
        {
            if (error === null)
            {
                resolve(key);
            }
            else
            {
                reject(error);
            }
        });
    });

export const hashPassword = async (password: string, salt: Buffer = randomBytes(16)): Promise<string> =>
    `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${(await derive(password, salt, { n: N, r: R, p: P })).toString("base64url")}`;

export const verifyPassword = async (password: string, stored: string): Promise<boolean> =>
{
    const [kind, n, r, p, salt, hash, ...rest] = stored.split("$");
    const cost = { n: Number(n), r: Number(r), p: Number(p) };

    if (kind !== "scrypt" || salt === undefined || hash === undefined || rest.length > 0 || ![cost.n, cost.r, cost.p].every((value) => Number.isInteger(value) && value > 0) || cost.n > 2 ** 20)
    {
        return false;
    }

    const expected = Buffer.from(hash, "base64url");
    const given = await derive(password, Buffer.from(salt, "base64url"), cost).catch(() => Buffer.alloc(0));

    return expected.length === given.length && expected.length > 0 && timingSafeEqual(expected, given);
};
