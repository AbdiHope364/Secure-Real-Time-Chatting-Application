'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../../lib/api';

type Profile = { id: string; username: string; fullName?: string; bio?: string };

export default function ProfilePage() {
    const [profile, setProfile] = useState<Profile | null>(null);
    const [message, setMessage] = useState('');
    const [version, setVersion] = useState(0);
    const [hasPicture, setHasPicture] = useState(true);
    const [currentPassword, setCurrentPassword] = useState('');
    const [deletionMessage, setDeletionMessage] = useState('');
    const [requestingDeletion, setRequestingDeletion] = useState(false);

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

    async function requestAccountDeletion(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (requestingDeletion) return;

        if (currentPassword.length < 1 || currentPassword.length > 128) {
            setDeletionMessage('Enter your current password.');
            return;
        }

        setDeletionMessage('');
        setRequestingDeletion(true);
        try {
            const response = await apiFetch('/api/auth/account-deletion/request', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ currentPassword }),
            });

            if (response.status === 204) {
                // The API has already revoked the cookie and every server-side
                // session. A full navigation also discards in-memory session state.
                window.location.assign('/cancel-account-deletion?requested=1');
                return;
            }
            if (response.status === 400) {
                setDeletionMessage('Enter your current password and try again.');
            } else if (response.status === 401) {
                setDeletionMessage('Your current password is incorrect.');
            } else if (response.status === 403) {
                setDeletionMessage('Your request was not accepted. Please try again.');
            } else if (response.status === 429) {
                setDeletionMessage('Too many deletion requests. Please try again later.');
            } else {
                setDeletionMessage('We could not request account deletion. Please try again later.');
            }
        } catch {
            setDeletionMessage('We could not request account deletion. Please try again later.');
        } finally {
            setCurrentPassword('');
            setRequestingDeletion(false);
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

            <section className="space-y-3 rounded border p-4" aria-labelledby="delete-account-heading">
                <h2 id="delete-account-heading" className="text-xl font-medium">Delete account</h2>
                <p>
                    Requesting deletion deactivates your account immediately and signs you out everywhere. You can cancel the request for 14 days by confirming your email and password. After 14 days, your personal account records and avatar are permanently deleted.
                </p>

                <form className="space-y-3" onSubmit={requestAccountDeletion} noValidate>
                    <label className="block">
                        Current password
                        <input
                            className="block w-full rounded border p-2"
                            type="password"
                            autoComplete="current-password"
                            maxLength={128}
                            required
                            disabled={requestingDeletion}
                            value={currentPassword}
                            onChange={(event) => {
                                setCurrentPassword(event.target.value);
                                setDeletionMessage('');
                            }}
                        />
                    </label>
                    <button className="rounded border px-4 py-2 disabled:opacity-50" type="submit" disabled={requestingDeletion}>
                        {requestingDeletion ? 'Requesting deletion…' : 'Request account deletion'}
                    </button>
                    {deletionMessage && <p role="alert">{deletionMessage}</p>}
                </form>
            </section>
        </main>
    );
}
