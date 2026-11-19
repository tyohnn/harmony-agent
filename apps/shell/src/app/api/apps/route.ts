import { connection } from "next/server";
import { Option, Schema } from "effect";

import { appLogos, appSkills, grantedPermissions, grantedPermissionsOf, installApp, installKinds, installWithConsent, listApps } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 내가 추가한 앱의 목록과, 녹화 재생 창의 시험 문(매니페스트로 추가).
 *
 * ⚠ **매니페스트로 추가하는 길은 사람의 화면에서 걷었다**(2026-11-18, `docs/decisions/2026-11-18-앱은-스토어에서-오고-사람이-더하는-것은-업로드와-커스텀-커넥터뿐이다.md`).
 *    사람이 직접 더하는 길은 플러그인 업로드(`POST /api/plugin-uploads`)와 커스텀 커넥터(`POST /api/custom-connectors`)뿐이다. 이 `POST` 는 e2e 와 개발이 웹훅 · `opens` ·
 *    정해 둔 앱 번호를 가진 본보기 앱을 세우는 시험 문으로만 남고, 실물 모드(`KERNEL_MODE=real`, 운영)에서는 404 다.
 *
 * ⚠ **동의 화면을 지난 설치는 `{ manifest, granted }` 를 보낸다**(9단계). `granted` 는 사람이 켠 권한이고, 청하지 않은 이름은 버린다.
 *    매니페스트만 보낸 설치(7 · 8단계의 API)는 동의를 적지 않아 그때 허용하던 권한(`conversation.read` · `agent.wake`)만 갖는다.
 * ⚠ 목록과 설치의 답에는 앱이 지금 가진 권한(`granted`)을 함께 싣는다. 매니페스트의 `permissions` 는 앱이 청한 것이다.
 * ⚠ 목록의 답에는 로고의 자리(`logo`: 카탈로그 커넥터의 정적 파일이거나 스토어 목록의 버전에 담긴 로고)를 싣는다. 없으면 화면이 이름의 첫 글자로 그린다.
 * ⚠ 목록의 답에는 앱에 든 스킬(`skills`: 스토어의 목록으로 설치한 버전의 패키지에 든 것)을 싣는다. 앱 개발자의 것이라 화면은 읽기 전용으로 보인다. 없으면 칸이 없다.
 * ⚠ 목록의 답에는 설치의 출처(`kind`: `org` · `connector` · `listing` · `version` · `pasted`)를 싣는다. 「앱」 화면이 줄마다 조직 앱 · 커넥터 · 스토어 앱을 가른다(2026-11-16).
 * ⚠ 같은 번호로 다시 설치하면 매니페스트를 바꾼다. 로그인이 없는 창이라 누구나 설치한다(`apps/shell/CLAUDE.md`).
 */
const Consented = Schema.Struct({ manifest: Schema.Unknown, granted: Schema.Array(Schema.String) });

export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const [apps, logos, skills, kinds] = await Promise.all([listApps(kernel), appLogos(kernel), appSkills(kernel), installKinds(kernel)]);
    const granted = await grantedPermissionsOf(apps, kernel);

    return Response.json(apps.map((app) => ({
        ...app,
        granted: granted[app.id] ?? [],
        kind: kinds[app.id] ?? "pasted",
        ...(logos[app.id] === undefined ? {} : { logo: logos[app.id] }),
        ...(skills[app.id] === undefined ? {} : { skills: skills[app.id] }),
    })));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    // ⚠ 매니페스트로 앱을 세우는 문은 e2e 의 시험 문이다. e2e 서버가 OS_MANIFEST_INSTALL=on 을 적을 때만 열고, 운영 · 로컬 개발 · 실물 모드에서는 404 다
    if (kernel.mode === "real" || process.env.OS_MANIFEST_INSTALL !== "on")
    {
        return Response.json({ error: "앱은 스토어 · 플러그인 업로드 · 커스텀 커넥터로 추가해 주세요." }, { status: 404 });
    }

    const body: unknown = await request.json().catch(() => null);
    const consented = Schema.decodeUnknownOption(Consented)(body);

    if (Option.isSome(consented))
    {
        const installed = await installWithConsent(consented.value.manifest, consented.value.granted, kernel);

        return installed.ok
            ? Response.json({ ...installed.manifest, granted: installed.grant.permissions }, { status: 201 })
            : Response.json({ error: installed.reason }, { status: 400 });
    }

    const result = await installApp(body, kernel);

    return result.ok
        ? Response.json({ ...result.manifest, granted: await grantedPermissions(result.manifest, kernel) }, { status: 201 })
        : Response.json({ error: result.reason }, { status: 400 });
});
