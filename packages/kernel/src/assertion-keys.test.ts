import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { assertionKeys, signJwt } from "./assertion-keys";

/**
 * 채널의 신원 증서에 서명하는 열쇠. 앱의 인가 서버는 우리 창의 JWKS 로 증서를 확인한다.
 */
const root = mkdtempSync(join(tmpdir(), "kernel-assertion-keys-"));
const pemOf = (): string => generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("증서의 열쇠", () =>
{
    it("서명한 증서는 JWKS 의 같은 번호의 열쇠로 확인되고, 머리는 ES256 과 열쇠 번호다", () =>
    {
        const keys = assertionKeys(root, { KERNEL_ASSERTION_KEY: pemOf() });

        if (!keys.ok)
        {
            throw new Error("열쇠를 읽지 못했다");
        }

        const jwt = signJwt(keys, { sub: "channel" });
        const [head = "", body = "", signature = ""] = jwt.split(".");
        const header = JSON.parse(Buffer.from(head, "base64url").toString("utf8")) as Record<string, string>;
        const jwk = keys.jwks.keys.find((key) => key.kid === header.kid);

        expect(header).toEqual({ alg: "ES256", typ: "JWT", kid: keys.kid });
        expect(jwk).toMatchObject({ kty: "EC", crv: "P-256", alg: "ES256", use: "sig" });
        expect(verify("sha256", Buffer.from(`${head}.${body}`), { key: createPublicKey({ key: { ...jwk }, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
        expect(JSON.stringify(keys.jwks)).not.toContain("\"d\"");
    });

    it("base64 로 적은 PEM 도 읽고, 앞선 열쇠는 JWKS 에만 싣는다", () =>
    {
        const current = pemOf();
        const previous = pemOf();
        const keys = assertionKeys(root, { KERNEL_ASSERTION_KEY: Buffer.from(current).toString("base64"), KERNEL_ASSERTION_KEY_PREVIOUS: previous });
        const again = assertionKeys(root, { KERNEL_ASSERTION_KEY: current });

        expect(keys.ok && again.ok && keys.kid === again.kid).toBe(true);
        expect(keys.ok ? keys.jwks.keys.map((key) => key.kid) : []).toHaveLength(2);
    });

    it("모양이 틀린 열쇠 · P-256 이 아닌 열쇠는 받지 않고, 프로덕션에서 열쇠가 없으면 짓지 않으며, 개발에서는 0600 파일을 만들어 다시 쓴다", () =>
    {
        const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();

        expect(assertionKeys(root, { KERNEL_ASSERTION_KEY: "not-a-key" })).toEqual({ ok: false, reason: "invalid" });
        expect(assertionKeys(root, { KERNEL_ASSERTION_KEY: rsa })).toEqual({ ok: false, reason: "invalid" });
        expect(assertionKeys(root, { NODE_ENV: "production" })).toEqual({ ok: false, reason: "missing" });

        const first = assertionKeys(root, {});
        const second = assertionKeys(root, {});

        expect(first.ok && second.ok && first.kid === second.kid).toBe(true);
        expect(statSync(join(root, ".sessions", "assertion.key")).mode & 0o777).toBe(0o600);
    });
});
