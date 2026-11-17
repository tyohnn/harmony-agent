"use client";

import { useCallback, useEffect, useState } from "react";
import { Schema } from "effect";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { PublisherView } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

/**
 * 콘솔 › 개발자 프로필(7c). 사람 하나에 하나이고, 커넥터 · 패키지는 이 프로필의 것이다. 스토어에서 앱 옆에 표시 이름이 선다.
 */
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
            <h2 className="font-medium">{profile === null ? "개발자 프로필 만들기" : "스토어에 보일 정보"}</h2>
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
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <div><Button disabled={saving || displayName.trim() === ""} onClick={save}>{profile === null ? "만들기" : "저장"}</Button></div>
        </Card>
    );
}

export function ProfileScreen()
{
    const [profile, setProfile] = useState<PublisherView | null | undefined>(undefined);

    const load = useCallback((): void =>
    {
        void read(Schema.NullOr(PublisherView), paths.publisherApi()).then((found) => setProfile(found ?? null));
    }, []);

    useEffect(load, [load]);

    return (
        <ScreenFrame title="개발자 프로필">
            {profile === undefined ? null : <ProfileForm key={profile?.id ?? "new"} profile={profile} onSaved={load} />}
        </ScreenFrame>
    );
}
