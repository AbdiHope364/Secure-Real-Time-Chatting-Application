'use client';

import { useEffect, useState } from 'react';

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

    useEffect(() => {
        fetch('/api/privacy', { credentials: 'include' })
            .then((res) => (res.ok ? res.json() : Promise.reject()))
            .then(setSettings)
            .catch(() => setMessage('Could not load your settings.'));
    }, []);

    async function change(key: string, value: string | boolean) {
        const res = await fetch('/api/privacy', {
            method: 'PATCH',
            credentials: 'include',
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
        </main>
    );
}