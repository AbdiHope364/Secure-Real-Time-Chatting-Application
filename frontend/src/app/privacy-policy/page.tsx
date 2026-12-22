import Link from "next/link";

export default function PrivacyPolicyPage() {
  return (
    <main className="container stack" style={{ gap: "1.25rem" }}>
      <div className="row-between">
        <h1 style={{ margin: 0, fontSize: "1.5rem" }}>Privacy Policy</h1>
        <Link href="/" className="btn btn-secondary btn-sm">
          Home
        </Link>
      </div>

      <section className="card stack">
        <p style={{ margin: 0 }}>
          SecureChat is designed around Privacy by Design and data minimization.
        </p>
        <ul style={{ margin: 0, paddingLeft: "1.25rem", lineHeight: 1.7 }}>
          <li>Passwords are stored only as bcrypt hashes.</li>
          <li>Refresh tokens are hashed with SHA-256 and revoked on logout.</li>
          <li>Other users only see your public profile (username and display name), never your email.</li>
          <li>Deleted messages have their content cleared immediately from storage.</li>
          <li>Blocking prevents direct conversations and message delivery in either direction.</li>
        </ul>
      </section>
    </main>
  );
}
