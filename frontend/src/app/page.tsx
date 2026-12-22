"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "../components/AuthProvider";

export default function HomePage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && user) {
      router.replace("/chat");
    }
  }, [loading, user, router]);

  return (
    <main className="page-center">
      <div className="card auth-card stack">
        <div>
          <h1 style={{ margin: 0, fontSize: "1.6rem" }}>SecureChat</h1>
          <p className="muted" style={{ marginTop: "0.45rem" }}>
            Privacy-focused real-time messaging with JWT sessions, blocking controls, and message
            management.
          </p>
        </div>

        <div className="row">
          <Link href="/login" className="btn" style={{ flex: 1 }}>
            Sign in
          </Link>
          <Link href="/register" className="btn btn-secondary" style={{ flex: 1 }}>
            Create account
          </Link>
        </div>

        <div style={{ fontSize: "0.85rem", textAlign: "center" }}>
          <Link href="/privacy-policy">Privacy Policy</Link>
        </div>
      </div>
    </main>
  );
}
