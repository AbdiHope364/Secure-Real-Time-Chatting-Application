'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../../../lib/api';

type Settings = Record<string, string | boolean>;

const choices = [
    ['profileVisibility', 'Who can see your profile'],
    ['onlineVisibility', 'Who can see when you are online'],
    ['lastSeen', 'Who can see when you were last seen'],
    ['messageRequests', 'Who can send you message requests'],
];

const switches = [
    ['readReceipts', 'Send read receipts'],
    ['searchableByName', 'Let people find you by name'],
];

export default function PrivacySettingsPage() {
    const [settings, setSettings] = useState<Settings | null>(null);
    const [message, setMessage] = useState('');
    const [currentPassword, setCurrentPassword] = useState('');
    const [deletionMessage, setDeletionMessage] = useState('');
    const [requestingDeletion, setRequestingDeletion] = useState(false);

    useEffect(() => {
        apiFetch('/api/privacy')
            .then((res) => (res.ok ? res.json() : Promise.reject()))
            .then(setSettings)
            .catch(() => setMessage('Could not load your settings.'));
    }, []);

    async function change(key: string, value: string | boolean) {
        const res = await apiFetch('/api/privacy', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ [key]: value }),
        }).catch(() => null);

        if (!res?.ok) {
            setMessage('Could not save. Try again.');
            return;
        }
        setSettings((old) => ({ ...old, [key]: value }));
        setMessage('Saved');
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

    if (!settings) return <p className="p-6">{message || 'Loading…'}</p>;

    return (
        <main className="mx-auto max-w-md space-y-4 p-6">
            <h1 className="text-2xl font-semibold">Privacy settings</h1>

            {choices.map(([key, label]) => (
                <label key={key} className="block">
                    {label}
                    <select
                        className="block w-full rounded border p-2"
                        value={String(settings[key])}
                        onChange={(e) => change(key, e.target.value)}
                    >
                        <option value="EVERYONE">Everyone</option>
                        <option value="CONTACTS">Contacts</option>
                        <option value="NOBODY">Nobody</option>
                    </select>
                </label>
            ))}

            {switches.map(([key, label]) => (
                <label key={key} className="flex gap-2">
                    <input
                        type="checkbox"
                        checked={Boolean(settings[key])}
                        onChange={(e) => change(key, e.target.checked)}
                    />
                    {label}
                </label>
            ))}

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
