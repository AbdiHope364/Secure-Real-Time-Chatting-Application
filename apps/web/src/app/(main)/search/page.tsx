'use client';

import { useState } from 'react';

type FoundUser = { id: string; username: string; fullName?: string };

export default function SearchPage() {
    const [query, setQuery] = useState('');
    const [users, setUsers] = useState<FoundUser[]>([]);
    const [message, setMessage] = useState('');

    async function search() {
        const text = query.trim();
        setUsers([]);
        if (text.length < 3) {
            setMessage('Enter at least 3 characters.');
            return;
        }
        setMessage('Searching…');
        const res = await fetch(`/api/users/search?q=${encodeURIComponent(text)}`, {
            credentials: 'include',
        }).catch(() => null);
        if (!res?.ok) {
            setMessage(res?.status === 429 ? 'Too many searches. Wait a minute.' : 'Search failed. Try again.');
            return;
        }
        const found: FoundUser[] = await res.json();
        setUsers(found);
        setMessage(found.length ? '' : 'No users found. Try their exact username.');
    }

    return (
        <main className="mx-auto max-w-md space-y-4 p-6">
            <h1 className="text-2xl font-semibold">Find people</h1>

            <input
                className="block w-full rounded border p-2"
                aria-label="Username or name"
                placeholder="Username or name"
                maxLength={50}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') search();
                }}
            />
            <button className="rounded border px-4 py-2" onClick={search}>Search</button>

            <p role="status">{message}</p>

            <ul>
                {users.map((user) => (
                    <li key={user.id} className="border-b py-2">
                        @{user.username} {user.fullName}
                    </li>
                ))}
            </ul>
        </main>
    );
}