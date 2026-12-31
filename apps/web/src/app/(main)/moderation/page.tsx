'use client';

import { useState } from 'react';
import { Check, Flag, ShieldAlert } from 'lucide-react';

type Report = { id: string; category: string; about: string; submitted: string; status: 'Open' | 'Resolved'; details: string };

const sampleReports: Report[] = [
  { id: 'R-2048', category: 'Harassment', about: '@user-184', submitted: 'Today, 9:14 AM', status: 'Open', details: 'The report describes repeated unwanted messages after asking the sender to stop.' },
  { id: 'R-2047', category: 'Spam', about: '@user-092', submitted: 'Today, 8:32 AM', status: 'Open', details: 'Several unsolicited links were sent in a short period.' },
  { id: 'R-2046', category: 'Inappropriate content', about: '@user-310', submitted: 'Yesterday', status: 'Resolved', details: 'The reported profile content was reviewed and no action was required.' },
];

export default function ModerationPage() {
  const [reports, setReports] = useState(sampleReports);
  const [filter, setFilter] = useState('All reports');
  const [selectedId, setSelectedId] = useState(sampleReports[0].id);
  const visible = reports.filter((report) => filter === 'All reports' || report.status === filter);
  const selected = reports.find((report) => report.id === selectedId);

  function resolveSelected() {
    if (!selected) return;
    setReports((current) => current.map((report) => report.id === selected.id ? { ...report, status: 'Resolved' } : report));
  }

  return (
    <main className="page-content moderation-page">
      <header className="page-heading"><div><h1>Moderation</h1><p>Review reports and help keep conversations respectful.</p></div><span className="status-badge warning"><ShieldAlert aria-hidden="true" />Moderator preview</span></header>
      <div className="inline-alert"><Flag aria-hidden="true" /><span><strong>Design preview only.</strong> Report records and actions below are sample content and aren’t connected to live reports. Moderator access must be enforced by the application before launch.</span></div>
      <div className="moderation-layout">
        <section className="surface-card report-list-card">
          <div className="report-list-heading"><h2>Reports</h2><label className="sr-only" htmlFor="report-filter">Filter reports by status</label><select id="report-filter" className="form-select" value={filter} onChange={(event) => setFilter(event.target.value)}><option>All reports</option><option>Open</option><option>Resolved</option></select></div>
          <div className="moderation-table-wrap">
            <table className="moderation-table">
              <thead><tr><th>Report</th><th>Reason</th><th>Status</th></tr></thead>
              <tbody>
                {visible.map((report) => <tr key={report.id} className={selectedId === report.id ? 'selected' : ''}><td><button className="report-select" type="button" onClick={() => setSelectedId(report.id)}><strong>{report.id}</strong><span>{report.submitted}</span></button></td><td>{report.category}<span className="report-about">{report.about}</span></td><td><span className={`status-badge ${report.status === 'Open' ? 'warning' : 'success'}`}>{report.status}</span></td></tr>)}
              </tbody>
            </table>
            {!visible.length && <div className="empty-state"><h2>No reports here</h2><p>Try a different status filter.</p></div>}
          </div>
        </section>
        {selected && (
          <aside className="surface-card report-detail">
            <span className={`status-badge ${selected.status === 'Open' ? 'warning' : 'success'}`}>{selected.status}</span>
            <h2>{selected.category}</h2><p className="report-detail-id">{selected.id} · submitted {selected.submitted}</p>
            <div className="report-detail-section"><span>Reported account</span><strong>{selected.about}</strong></div>
            <div className="report-detail-section"><span>Details provided</span><p>{selected.details}</p></div>
            <button className="button-primary" type="button" disabled={selected.status === 'Resolved'} onClick={resolveSelected}><Check aria-hidden="true" />{selected.status === 'Resolved' ? 'Resolved' : 'Mark resolved'}</button>
          </aside>
        )}
      </div>
    </main>
  );
}
