# Privacy

Privacy policy, retention, and deletion documentation.
## Profiles, search and privacy

This part explains how we handle personal information in user profiles and
search. Our starting point is simple: collect only what we need, and keep it
private unless the user chooses to share it.

### What we collect

We ask for a full name, username and email when someone registers. The name and
username help people recognise each other, and the email is used for the
account itself. Profile and search results never include the email.

A bio and profile picture are optional. Before saving a picture, we check that
it really is a JPEG, PNG or WebP, resize it, and remove hidden details such as
the location where it was taken. It also gets a random file name.

### Our default settings

New users start with careful settings, which they can change at any time.

Profile details, online status, last seen and message requests are hidden from
everyone by default (`NOBODY`). Read receipts are off. People can't find a user
by real name unless that user allows it. Anyone who knows an exact username can
still find an active account unless blocked.

### Moderation, reports and administration

Moderators and administrators cannot list, browse or read private conversations,
participant lists or surrounding message history.

- **Viewing reported messages:** When an active conversation member submits a
  report, the server verifies that the reporter belongs to that conversation and
  that the reported message belongs to it. Moderators and administrators can
  view only that single reported message, the report category and details, and
  minimum account status metadata needed to handle the report—never surrounding
  messages. Every view of reported content creates an audit log entry without
  copying the message text into the log.
- **What administrators can see:** Administrators can view account metadata
  (username, full name, email, role, account status, active sessions, privacy
  settings and report counts), aggregate platform statistics, username
  reservations, platform settings and audit logs.
- **What moderators and administrators can do:** Moderators and administrators
  can review and update report statuses (`OPEN`, `UNDER_REVIEW`, `RESOLVED`,
  `DISMISSED`). Administrators can also change account roles, revoke active
  sessions, remove profile pictures, suspend or unsuspend accounts (blocking
  login and disconnecting live sessions), cancel pending deletions, permanently
  delete accounts (reserving the normalized username for 90 days) and update
  platform controls such as registration availability and maintenance mode.

### Keeping and deleting data

Users can edit their name, bio and settings. Replacing or removing a picture
deletes the old file. When someone requests account deletion, the account is
deactivated and can be restored for 14 days. After that, a cleanup job removes
the account, profile, settings, sessions, reset tokens and picture. The
username stays reserved for 90 days so nobody else can take it right away.

### Still to do

- Confirm the cleanup job is scheduled to run; otherwise accounts are not removed.
- Agree on what "contacts" means.
- Add user blocking enforcement to this document and the policy when built.
- Document message anonymization and report/audit-log retention periods.
- Add the team contact and effective date.
