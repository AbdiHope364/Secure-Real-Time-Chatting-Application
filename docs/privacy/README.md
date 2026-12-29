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

Profile details are limited to contacts. Online status and last seen are hidden
from everyone, because they can reveal a person's daily habits. Read receipts
are off. People can't find a user by real name unless that user allows it.

We made two choices to keep the app usable. Anyone can send a message request,
so new users can still be reached. Anyone who knows an exact username can also
find that account, unless one of them has blocked the other.

### Keeping and deleting data

Users can edit their name, bio and settings. Replacing or removing a picture
deletes the old file. When someone requests account deletion, the account is
deactivated and can be restored for 14 days. After that, a cleanup job removes
the account, profile, settings, sessions, reset tokens and picture. The
username stays reserved for a while so nobody else can take it right away.

### Still to do

- Confirm the cleanup job is scheduled to run; otherwise accounts are not removed.
- Agree on what "contacts" means.
- Add messaging, groups, blocking and reports to this document and the policy
  when they are built.
- Add the team contact and effective date.