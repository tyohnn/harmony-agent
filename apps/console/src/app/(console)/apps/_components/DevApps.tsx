"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Option, Schema } from "effect";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { DevBundleView, SUBMISSION_STATUS, type VersionView } from "@/lib/store";

/**
 * 콘솔 › 내 앱(7c-2). 패키지 ZIP 을 올리고, 버전마다 써 보기(제 조직에 설치) · 내기 · 제출 보기를 한다. 게시된 패키지이면 스토어에 게시됨을 적는다.
 *
 * ⚠ 같은 ZIP 을 다시 업로드하면 같은 버전이다. 고쳤으면 `plugin.json` 의 버전을 올려 새 ZIP 을 올린다.
 * ⚠ 검사에 걸린 ZIP 은 버전이 서지 않고 고칠 곳이 모두 선다.
 */
const Uploaded = Schema.Struct({ created: Schema.Boolean, version: Schema.Struct({ read: Schema.Struct({ appId: Schema.String, version: Schema.String }) }) });

const Failure = Schema.Struct({ error: Schema.String, issues: Schema.optionalKey(Schema.Array(Schema.String)) });

function Upload({ onUploaded }: { readonly onUploaded: () => void })
{
    const [file, setFile] = useState<File | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const [issues, setIssues] = useState<ReadonlyArray<string>>([]);

    const upload = (): void =>
    {
        if (file === null)
        {
            return;
        }

        setBusy(true);
        setNote(null);
        setIssues([]);
        void file.arrayBuffer().then(async (bytes) =>
        {
            const response = await fetch(paths.devAppsApi(), { method: "POST", headers: { "content-type": "application/zip" }, body: bytes }).catch(() => undefined);
            const body: unknown = await response?.json().catch(() => null);

            setBusy(false);

            if (response?.ok === true)
            {
                const decoded = Schema.decodeUnknownOption(Uploaded)(body);

                setNote(Option.isSome(decoded) ? `${decoded.value.version.read.appId} ${decoded.value.version.read.version} ${decoded.value.created ? "버전을 업로드했어요." : "이미 업로드한 버전이에요."}` : "업로드했어요.");
                onUploaded();

                return;
            }

            const failure = Schema.decodeUnknownOption(Failure)(body);

            setNote(Option.isSome(failure) ? failure.value.error : "업로드하지 못했어요. 다시 해 주세요.");
            setIssues(Option.isSome(failure) ? failure.value.issues ?? [] : []);
        });
    };

    return (
        <Card className="gap-4 px-4 py-4">
            <h2 className="font-medium">앱 업로드</h2>
            <Field>
                <FieldLabel htmlFor="bundle-zip">패키지 ZIP</FieldLabel>
                <Input id="bundle-zip" type="file" accept=".zip,application/zip" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                <FieldDescription>plugin.json, mcp.json, skills가 든 폴더를 ZIP으로 묶어 주세요.</FieldDescription>
            </Field>
            {note === null ? null : <p role="status" className="text-[length:var(--ui-text-sm)]">{note}</p>}
            {issues.length === 0 ? null : <ul aria-label="고칠 곳" className="flex flex-col gap-0.5 text-[length:var(--ui-text-sm)] text-destructive">{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
            <div><Button disabled={busy || file === null} onClick={upload}>업로드</Button></div>
        </Card>
    );
}

function VersionRow({ version, published, onChanged }: { readonly version: VersionView; readonly published: boolean; readonly onChanged: () => void })
{
    const [note, setNote] = useState<string | null>(null);
    const status = version.submission === undefined ? undefined : SUBMISSION_STATUS[version.submission.status];

    const tryOut = (): void =>
    {
        void send(Schema.Struct({ appId: Schema.String }), paths.devVersionInstallApi(version.id), json("POST", {})).then((sent) =>
        {
            setNote(sent.ok ? "이 조직에 설치했어요." : sent.error);
            onChanged();
        });
    };

    return (
        <li data-version={version.read.version} className="flex flex-wrap items-center gap-2 border-t py-2 text-[length:var(--ui-text-sm)] first:border-t-0">
            <span className="font-medium">버전 {version.read.version}</span>
            <code className="text-[length:var(--ui-text-xs)] text-muted-foreground">{version.hash.slice(0, 8)}</code>
            {status === undefined ? null : <StatusBadge tone={status.tone} label={status.label} />}
            {published ? <Badge variant="secondary">스토어에 게시됨</Badge> : null}
            <span className="ml-auto flex gap-1">
                <Button variant="ghost" size="sm" onClick={tryOut}>써 보기</Button>
                {version.submission === undefined
                    ? <Button variant="outline" size="sm" nativeButton={false} render={<Link href={paths.submitVersion(version.id)} />}>제출하기</Button>
                    : <Button variant="outline" size="sm" nativeButton={false} render={<Link href={paths.submission(version.submission.id)} />}>제출 보기</Button>}
            </span>
            {note === null ? null : <span role="status" className="w-full text-[length:var(--ui-text-xs)] text-muted-foreground">{note}</span>}
        </li>
    );
}

export function DevApps()
{
    const [bundles, setBundles] = useState<ReadonlyArray<DevBundleView>>([]);

    const load = useCallback((): void =>
    {
        void read(Schema.Array(DevBundleView), paths.devAppsApi()).then((found) => setBundles(found ?? []));
    }, []);

    useEffect(load, [load]);

    return (
        <section aria-label="내 앱" className="flex flex-col gap-3">
            {bundles.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 업로드한 앱이 없어요.</p>
                : (
                    <ul className="flex flex-col gap-2">
                        {bundles.map((row) => (
                            <li key={row.bundle.id} data-bundle={row.bundle.appId}>
                                <Card className="gap-1 px-4 py-3">
                                    <span className="flex items-center gap-2">
                                        <Link href={paths.app(row.bundle.appId)} className="font-medium underline-offset-4 hover:underline">{row.versions[0]?.read.displayName ?? row.bundle.appId}</Link>
                                        <code className="text-[length:var(--ui-text-xs)] text-muted-foreground">{row.bundle.appId}</code>
                                        {row.listing === undefined ? null : <a href={paths.storeApp(row.listing.slug)} target="_blank" rel="noreferrer" className="ml-auto text-[length:var(--ui-text-sm)] underline-offset-4 hover:underline">스토어에서 보기</a>}
                                    </span>
                                    <ul aria-label="버전">{row.versions.map((version) => <VersionRow key={version.id} version={version} published={row.listing?.versionId === version.id} onChanged={load} />)}</ul>
                                </Card>
                            </li>
                        ))}
                    </ul>
                )}
            <Upload onUploaded={load} />
        </section>
    );
}
