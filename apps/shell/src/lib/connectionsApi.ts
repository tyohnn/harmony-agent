import { Schema } from "effect";

import { paths } from "./paths";
import { read } from "./request";

/**
 * 앱 연결 목록의 모양(`GET /api/connections?for=…`). 채널의 창은 서버가 읽어 넘기고(`(app)/_lib/loadChannelDialogs.ts`), 「내 연결」은 화면이 읽는다.
 *
 * ⚠ `"use client"` 를 두지 않는다. 서버 컴포넌트가 이 모양으로 창구의 답을 읽는다.
 */
export const Accounts = Schema.Struct({
    manageUrl: Schema.optionalKey(Schema.String),
    ready: Schema.Boolean,
    agents: Schema.Array(Schema.Struct({
        deploymentId: Schema.String,
        name: Schema.String,
        state: Schema.Literals(["registered", "not-registered", "needs-reregister"]),
        scope: Schema.optionalKey(Schema.String),
    })),
});

export const ConnectionRow = Schema.Struct({
    appId: Schema.String,
    name: Schema.String,
    state: Schema.Literals(["not-connected", "connected", "needs-reconnect"]),
    protected: Schema.Boolean,
    reason: Schema.optionalKey(Schema.String),
    manageable: Schema.Boolean,
    account: Schema.optionalKey(Schema.Struct({ id: Schema.String, label: Schema.String })),
    agents: Schema.optionalKey(Accounts),
    missingScope: Schema.optionalKey(Schema.String),
    blockedTools: Schema.optionalKey(Schema.Array(Schema.String)),
});

export const Connections = Schema.Struct({ holder: Schema.String, rows: Schema.Array(ConnectionRow) });

export type Connections = typeof Connections.Type;

export const connectionsOf = (target: string): Promise<Connections | undefined> => read(Connections, paths.connectionsApi(target));
