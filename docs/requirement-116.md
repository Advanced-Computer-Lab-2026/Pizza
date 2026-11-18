# Google Calendar synchronization (requirement 116)

The student connects Google Calendar from **Weekly schedule**. OAuth always offers
an account chooser. The selected Google account is saved on the university account;
changing the Google account currently open in the browser does not replace it.
The calendar panel displays the connected email and provides **Change Google
account** and **Open connected Google Calendar**.

After choosing the intended account, select **Sync Google Calendar**. The result
identifies the destination email, teaching dates and university timezone. Open the
provided calendar link to view the relevant teaching week in that Google account.
Google may ask the student to sign in to that account if necessary.

Normal students can sync a final assigned schedule, including its final swap
statuses. Advising students must have a `Processed` schedule. Drafts, incomplete
meetings and teaching periods without matching classes cannot report success.
Each assigned weekly meeting becomes a recurring series bounded by the teaching
period in `GOOGLE_TIME_ZONE` (default `Africa/Cairo`), with course code, course
name, slot type, group, room, time and available instructor names. Google expands
the recurrence in that timezone, preserving campus class times through DST.

The first sync after this change replaces previously tracked individual events
with recurring series. Subsequent syncs update existing series and remove tracked
meetings no longer assigned. Unrelated personal events are not touched. Switching
Google accounts starts fresh event mappings and requires the new account's own
refresh token. Existing events in the previous account stay there.

## Configuration

Use the Google settings in `server/.env.example`, with real secrets in the ignored
`server/.env`. Enable Google Calendar API, create a Web application OAuth client,
and register the exact `GOOGLE_REDIRECT_URI`. Keep the token encryption key stable.
Restart the backend after code or environment changes, and refresh the frontend.

### Use your own Google Cloud project

1. Sign in to [Google Cloud Console](https://console.cloud.google.com/) using the
   Google account that should own the configuration. Create a project, for example
   `University Scheduling - Nour`, and select it.
2. In **APIs & Services → Library**, find **Google Calendar API** and enable it.
3. Open **Google Auth Platform → Branding → Get started** if prompted. Use
   `University Scheduling` as the app name and your Google email as the support
   and developer contact email. Select **External** as the audience. Complete any
   required Google account setup or terms yourself.
4. In **Audience → Test users → Add users**, add the Google email you will connect
   and save it. Keep the app in Testing for local development.
5. In **Data Access → Add or remove scopes**, include `openid`,
   `https://www.googleapis.com/auth/userinfo.email`, and
   `https://www.googleapis.com/auth/calendar.events`. Save the scope selection.
6. In **Clients → Create client**, choose **Web application** and name it
   `University Scheduling Local`. Under **Authorized redirect URIs**, add exactly
   `http://localhost:5000/api/calendar/google/callback`. This is a backend OAuth
   flow; JavaScript origins are not used by it. If you fill in that optional field,
   use `http://localhost:5173`. Create the client and download its JSON file.
7. From the `server` directory, import the downloaded file:

   ```powershell
   node scripts/configure-google-calendar.js --credentials "C:\Users\YOUR_NAME\Downloads\client_secret_YOUR_CLIENT.json"
   node scripts/configure-google-calendar.js --check
   ```

   The importer writes the secrets directly into ignored `server/.env`, validates
   that this is a Web application client with the exact callback, and removes stale
   saved connections when the client changes. Do not paste the secret into chat or
   commit the downloaded JSON to the repository. The `--check` command displays
   configuration status without displaying credentials.
8. Restart the backend, refresh the scheduling app, and open **My weekly schedule
   → Connect Google Calendar**. Select the Google account you added as a test user,
   grant Calendar access, then select **Sync Google Calendar**. Verify the displayed
   connected email and use **Open connected Google Calendar**.

To remove the local Google configuration and saved Google connections before
setting up a replacement, run `node scripts/configure-google-calendar.js --reset`
from `server`. This clears the local client ID/secret, rotates the local Google
token encryption key, deletes saved Google connection records and pending Google
OAuth states in the configured application database, and preserves other settings.
Google Calendar stays disconnected until replacement credentials are imported and
OAuth is completed again. Events already in a Google account and OAuth clients
owned by someone else's Google Cloud project are not deleted by this utility.

### Missing Calendar permissions

An OAuth sign-in can succeed even when the student declines the separate Calendar
permission. The app checks the actual granted scopes before accepting a connection
and again before synchronization. Email-only and read-only grants cannot create
or update events. A missing grant redirects with `google_calendar=missing_permissions`
or returns a readable reconnect message, without writing events or reporting sync
success.

If Google reports **Request had insufficient authentication scopes**, choose
**Change Google account**, select the intended account, and select the checkbox
for Calendar event access on Google's consent screen before continuing. Then sync
again. If Calendar access is absent from the consent screen, open the project's
**Google Auth Platform → Data Access**, add
`https://www.googleapis.com/auth/calendar.events`, save, and begin a fresh connection.
Changing scopes in the Cloud Console alone does not update an already granted
token; consent must be completed again.

## Verification

From `server`:

```powershell
node --test tests/google-calendar-sync.test.js tests/google-calendar-connection.test.js tests/google-calendar-api.test.js tests/slot-change-request.test.js
```

Tests cover account selection, connection labels, switching accounts without token
reuse, recurring dates and instructor details, migration/retry behavior, processed
schedule restrictions and empty-result rejection. HTTP and Google API responses
are mocked. Read-only live diagnosis additionally confirmed existing app-created
events in the saved account; changing accounts still requires the user's Google
OAuth sign-in and consent.

References: [Google OAuth web server flow](https://developers.google.com/identity/protocols/oauth2/web-server)
and [Google Calendar recurring events](https://developers.google.com/workspace/calendar/api/guides/recurringevents).
