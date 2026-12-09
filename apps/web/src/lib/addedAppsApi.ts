import { Schema } from "effect";

import { AppPermission } from "@os-playground/apps";

import { paths } from "./paths";
import { send, type Sent } from "./request";

/**
 * 사람이 스토어 밖에서 직접 더하는 두 길의 모양(2026-11-18): 플러그인 업로드(zip)와 커스텀 커넥터. 나머지 앱은 모두 스토어에서 온다.
 *
 * ⚠ 플러그인 업로드는 바이트를 싣는 multipart 라 브라우저가 창구를 바로 부른다(큰 몸 예외, `skillsApi.ts` 의 폴더 업로드와 같다).
 *    커스텀 커넥터는 Server Action(`appActions.ts` 의 `addCustomConnectorAction`)이다.
 */
export const UploadPreview = Schema.Struct({ appId: Schema.String, name: Schema.String, permissions: Schema.Array(AppPermission), skills: Schema.Number });

export type UploadPreview = typeof UploadPreview.Type;

export const PluginUploaded = Schema.Struct({ preview: UploadPreview, installed: Schema.Boolean });

/** 커스텀 커넥터를 더한 답: 앱 번호와 서버를 두드려 읽은 인증 */
export const CustomConnectorAdded = Schema.Struct({ appId: Schema.String, auth: Schema.Literals(["none", "oauth", "unknown"]) });

/**
 * 플러그인(zip)을 올린다. `granted` 를 주지 않으면 무엇이 들었는지만 읽고, 주면(빈 목록도) 켠 권한으로 추가한다.
 * 빈 목록은 빈 글 하나로 실어 「동의를 거쳤다」를 알린다.
 */
export const uploadPlugin = (file: Blob, granted?: ReadonlyArray<AppPermission>): Promise<Sent<typeof PluginUploaded.Type>> =>
{
    const form = new FormData();

    form.append("file", file);

    for (const permission of granted === undefined ? [] : granted.length === 0 ? [""] : granted)
    {
        form.append("granted", permission);
    }

    return send(PluginUploaded, paths.pluginUploadsApi(), { method: "POST", body: form });
};
