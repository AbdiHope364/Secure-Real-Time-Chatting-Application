const sections = [
    {
        title: 'What we collect and why',
        text: 'Your full name, username and email identify your account. Your password is stored only as a hash. A bio and picture are optional. We save your privacy settings. To keep you signed in, we use a session cookie and keep session records, including browser details and when the session was last used.',
    },
    {
        title: 'Who can see your information',
        text: 'Other users are not shown your email. Your privacy settings control who sees your profile. Signed-in users can find your account by typing your exact username, and by your name only if you allow it.',
    },
    {
        title: 'Password reset emails',
        text: 'When email delivery is enabled, we use Gmail to send password reset links, so Google processes your email address and that message.',
    },
    {
        title: 'Encryption',
        text: 'SecureChat does not offer end-to-end encryption.',
    },
    {
        title: 'Keeping and deleting data',
        text: 'You may request account deletion after confirming your current password. Your account is deactivated immediately and can be cancelled for 14 days by confirming your email and password; cancellation does not restore earlier sessions. After the waiting period, the account-deletion process removes personal account records and avatars, releases your email address, and reserves your username for 90 days.',
    },
    {
        title: 'Your choices',
        text: 'You can edit your profile, remove your picture, change your privacy settings and request account deletion.',
    },
    {
        title: 'Contact us',
        text: '[Team contact address and effective date.]',
    },
];

export default function PrivacyPolicyPage() {
    return (
        <main className="mx-auto max-w-2xl px-4 py-10">
            <h1 className="text-3xl font-semibold">SecureChat privacy policy</h1>
            {sections.map((section) => (
                <section key={section.title} className="mt-8">
                    <h2 className="text-xl font-medium">{section.title}</h2>
                    <p className="mt-2 leading-7">{section.text}</p>
                </section>
            ))}
        </main>
    );
}
