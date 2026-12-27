const sections = [
    {
        title: 'What we collect and why',
        text: 'Your full name, username and email identify your account. Your password is stored only as a hash. A bio and picture are optional. Messages and group membership are used to deliver conversations. Session and security records help protect accounts.',
    },
    {
        title: 'Who can see your information',
        text: 'Other users are not shown your email. Your privacy settings control who sees your profile. Anyone who types your exact username can find your account. Authorized moderators review reports.',
    },
    {
        title: 'Encryption',
        text: 'SecureChat does not offer end-to-end encryption. HTTPS protects data while it travels, but the service can access stored messages.',
    },
    {
        title: 'Keeping and deleting data',
        text: 'You may request account deletion after confirming your current password. Your account is deactivated immediately and can be cancelled for 14 days by confirming your email and password; cancellation does not restore earlier sessions. After the waiting period, the account-deletion process removes personal account records and avatars, releases your email address, and reserves your username for 90 days. Message anonymization, report retention, and audit-record retention will be described when those features are implemented.',
    },
    {
        title: 'Your choices',
        text: 'You can edit your profile, remove your picture, change your privacy settings, block users and request account deletion.',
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
