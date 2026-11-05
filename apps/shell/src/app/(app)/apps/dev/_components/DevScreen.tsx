"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { DevConnectorRow, issueText, PublisherView } from "@/lib/store";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { DevApps } from "./DevApps";

/**
 * 앱 › 개발자(7c). 개발자 프로필(사람 하나에 하나) · 내 커넥터(주소로 등록하면 스캔하고, 도메인을 확인한다) · 내 앱(묶음 올리기와 제출)이다.
 *
 * ⚠ 프로필이 없으면 프로필 만들기만 선다. 커넥터와 앱은 프로필의 것이다.
 * ⚠ 도메인 확인은 커넥터 호스트의 `/.well-known/os-playground-challenge` 에 토큰을 글 그대로 두는 것이다. 제출하려면 확인해야 한다.
 * ⚠ 같은 주소를 다른 개발자가 확인하지 않은 채 들고 있으면 등록 대신 「도메인을 확인하고 가져오기」가 선다.
 */
const Registered = Schema.Struct({ connector: Schema.Struct({ id: Schema.String }) });

const STATUS: Readonly<Record<DevConnectorRow["connector"]["status"], { readonly label: string; readonly tone: "secondary" | "outline" | "destructive" }>> = {
    verified: { label: "도메인 확인됨", tone: "secondary" },
    registered: { label: "도메인 확인 전", tone: "outline" },
    broken: { label: "닿지 않음", tone: "destructive" },
};

function ProfileForm({ profile, onSaved }: { readonly profile: PublisherView | null; readonly onSaved: () => void })
{
    const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
    const [website, setWebsite] = useState(profile?.website ?? "");
    const [supportEmail, setSupportEmail] = useState(profile?.supportEmail ?? "");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const save = (): void =>
    {
        setSaving(true);
        setError(null);
        void send(PublisherView, paths.publisherApi(), json("PUT", { displayName, website, supportEmail })).then((sent) =>
        {
            setSaving(false);

            if (sent.ok)
            {
                onSaved();

                return;
            }

            setError(sent.error);
        });
    };

    return (
        <Card className="gap-4 px-4 py-4">
            <h2 className="font-medium">{profile === null ? "개발자 프로필 만들기" : "개발자 프로필"}</h2>
            <Field>
                <FieldLabel htmlFor="publisher-name">표시 이름</FieldLabel>
                <Input id="publisher-name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
                <FieldDescription>스토어에서 앱 옆에 보이는 이름이에요.</FieldDescription>
            </Field>
            <Field>
                <FieldLabel htmlFor="publisher-website">웹사이트 (선택)</FieldLabel>
                <Input id="publisher-website" value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://" />
            </Field>
            <Field>
                <FieldLabel htmlFor="publisher-email">지원 메일 (선택)</FieldLabel>
                <Input id="publisher-email" value={supportEmail} onChange={(event) => setSupportEmail(event.target.value)} />
            </Field>
            {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
            <div><Button disabled={saving || displayName.trim() === ""} onClick={save}>{profile === null ? "만들기" : "저장"}</Button></div>
        </Card>
    );
}

function RegisterForm({ onRegistered }: { readonly onRegistered: () => void })
{
    const [url, setUrl] = useState("");
    const [name, setName] = useState("");
    const [slug, setSlug] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const register = (): void =>
    {
        setSaving(true);
        setError(null);
        void send(Registered, paths.devConnectorsApi(), json("POST", { url, name, slug })).then((sent) =>
        {
            setSaving(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setUrl("");
            setName("");
            setSlug("");
            onRegistered();
        });
    };

    return (
        <Card className="gap-4 px-4 py-4">
            <h2 className="font-medium">커넥터 등록</h2>
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">원격 MCP 서버의 주소를 넣으면 바로 두드려 도구를 읽어요.</p>
            <Field>
                <FieldLabel htmlFor="connector-url">서버 주소</FieldLabel>
                <Input id="connector-url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com/mcp" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                    <FieldLabel htmlFor="connector-name">이름</FieldLabel>
                    <Input id="connector-name" value={name} onChange={(event) => setName(event.target.value)} />
                </Field>
                <Field>
                    <FieldLabel htmlFor="connector-slug">슬러그</FieldLabel>
                    <Input id="connector-slug" value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="my-app" />
                    <FieldDescription>설치한 앱의 번호가 돼요. 영문 소문자 · 숫자 · 하이픈만 써요.</FieldDescription>
                </Field>
            </div>
            {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
            <div><Button disabled={saving || url.trim() === "" || name.trim() === "" || slug.trim() === ""} onClick={register}>등록</Button></div>
        </Card>
    );
}

function ConnectorRow({ row, onChanged }: { readonly row: DevConnectorRow; readonly onChanged: () => void })
{
    const [note, setNote] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const status = STATUS[row.connector.status];

    const act = (url: string, done: string): void =>
    {
        setBusy(true);
        setNote(null);
        void send(Schema.Unknown, url, { method: "POST" }).then((sent) =>
        {
            setBusy(false);
            setNote(sent.ok ? done : sent.error);
            onChanged();
        });
    };

    return (
        <li data-connector={row.connector.slug}>
            <Card className="gap-3 px-4 py-4">
                <span className="flex flex-wrap items-center gap-2">
                    <Link href={paths.storeConnector(row.connector.slug)} className="font-medium underline-offset-4 hover:underline">{row.connector.name}</Link>
                    <code className="text-[length:var(--ui-text-xs)] text-muted-foreground">{row.connector.slug}</code>
                    <Badge variant={status.tone}>{status.label}</Badge>
                    <span className="ml-auto flex gap-1">
                        <Button variant="ghost" size="sm" disabled={busy} onClick={() => act(paths.devConnectorScanApi(row.connector.id), "다시 스캔했어요.")}>다시 스캔</Button>
                        {row.connector.status === "verified" ? null : <Button variant="outline" size="sm" disabled={busy} onClick={() => act(paths.devConnectorVerifyApi(row.connector.id), "도메인을 확인했어요.")}>도메인 확인</Button>}
                    </span>
                </span>
                <code className="break-all text-[length:var(--ui-text-xs)] text-muted-foreground">{row.connector.url}</code>
                {row.connector.status === "verified"
                    ? null
                    : (
                        <div className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-[length:var(--ui-text-xs)]">
                            <span>아래 주소가 이 토큰을 글 그대로 돌려주면 확인돼요.</span>
                            <code className="break-all">{row.challenge.url}</code>
                            <code data-slot="challenge-token" className="break-all font-medium">{row.challenge.token}</code>
                        </div>
                    )}
                <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">
                    {row.scan === undefined ? "스캔 전" : row.scan.listed ? `도구 ${row.scan.tools.length}개` : row.scan.auth === "oauth" ? "로그인해야 도구를 읽어요" : "도구를 읽지 못했어요"}
                </span>
                {(row.scan?.issues.length ?? 0) === 0 ? null : <ul aria-label="스캔이 든 것" className="flex flex-col gap-0.5 text-[length:var(--ui-text-xs)] text-muted-foreground">{row.scan?.issues.map((issue, index) => <li key={index}>{issueText(issue)}</li>)}</ul>}
                {note === null ? null : <p role="status" className="text-[length:var(--ui-text-xs)]">{note}</p>}
            </Card>
        </li>
    );
}

export function DevScreen()
{
    const [profile, setProfile] = useState<PublisherView | null | undefined>(undefined);
    const [rows, setRows] = useState<ReadonlyArray<DevConnectorRow>>([]);

    const load = useCallback((): void =>
    {
        void read(Schema.NullOr(PublisherView), paths.publisherApi()).then((found) => setProfile(found ?? null));
        void read(Schema.Array(DevConnectorRow), paths.devConnectorsApi()).then((found) => setRows(found ?? []));
    }, []);

    useEffect(load, [load]);

    if (profile === undefined)
    {
        return null;
    }

    return (
        <ScreenFrame title="개발자">
            <p className="-mt-3 text-muted-foreground">커넥터를 등록하고 앱을 올려 스토어에 내요.</p>
            <ProfileForm key={profile?.id ?? "new"} profile={profile} onSaved={load} />
            {profile === null
                ? null
                : (
                    <>
                        <section aria-label="내 커넥터" className="flex flex-col gap-3">
                            <h2 className="font-medium">내 커넥터</h2>
                            {rows.length === 0 ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 등록한 커넥터가 없어요.</p> : <ul className="flex flex-col gap-2">{rows.map((row) => <ConnectorRow key={row.connector.id} row={row} onChanged={load} />)}</ul>}
                        </section>
                        <RegisterForm onRegistered={load} />
                        <DevApps />
                    </>
                )}
        </ScreenFrame>
    );
}
