'use client';

import { useEffect, useState } from 'react';

type Profile = { id: string; username: string; fullName?: string; bio?: string };

export default function ProfilePage() {
    const [profile, setProfile] = useState<Profile | null>(null);
    const [message, setMessage] = useState('');
    const [version, setVersion] = useState(0);
    const [hasPicture, setHasPicture] = useState(true);

    useEffect(() => {
        fetch('/api/users/me', { credentials: 'include' })
            .then((res) => (res.ok ? res.json() : Promise.reject()))
            .then(setProfile)
            .catch(() => setMessage('Could not load your profile.'));
    }, []);

    async function send(url: string, options: RequestInit) {
        const res = await fetch(url, { ...options, credentials: 'include' }).catch(() => null);
        setMessage(res?.ok ? 'Saved' : 'Could not save. Check your input and try again.');
        return Boolean(res?.ok);
    }

    function saveProfile() {
        send('/api/users/me', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fullName: profile?.fullName, bio: profile?.bio }),
        });
    }

    async function uploadPicture(file?: File) {
        if (!file) return;
        const form = new FormData();
        form.append('avatar', file);
        if (await send('/api/users/me/avatar', { method: 'PUT', body: form })) {
            setHasPicture(true);
            setVersion((v) => v + 1);
        }
    }

    async function removePicture() {
        if (await send('/api/users/me/avatar', { method: 'DELETE' })) {
            setHasPicture(false);
        }
    }

    if (!profile) return <p className="p-6">{message || 'Loading…'}</p>;

    return (
        <main className="mx-auto max-w-md space-y-4 p-6">
            <h1 className="text-2xl font-semibold">@{profile.username}</h1>

            {hasPicture && (
                <img
                    src={`/api/users/${profile.id}/avatar?v=${version}`}
                    alt="Your profile picture"
                    className="h-24 w-24 rounded-full"
                    onError={() => setHasPicture(false)}
                />
            )}

            <label className="block">
                Profile picture (JPEG, PNG or WebP, up to 2 MB)
                <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="block"
                    onChange={(e) => uploadPicture(e.target.files?.[0])}
                />
            </label>
            <button className="underline" onClick={removePicture}>Remove picture</button>

            <label className="block">
                Full name
                <input
                    className="block w-full rounded border p-2"
                    maxLength={80}
                    value={profile.fullName ?? ''}
                    onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
                />
            </label>

            <label className="block">
                Bio
                <textarea
                    className="block w-full rounded border p-2"
                    maxLength={160}
                    value={profile.bio ?? ''}
                    onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
                />
            </label>

            <button className="rounded border px-4 py-2" onClick={saveProfile}>Save profile</button>
            <p role="status">{message}</p>
        </main>
    );
}