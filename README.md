# InboxClean 📬✨

InboxClean is a local web-based dashboard client designed to help you search, filter, analyze, and automate the cleanup of a cluttered Gmail inbox. By caching email metadata locally in a SQLite database, you can run complex queries, inspect sender volumes, test rules (dry run), and batch delete/archive messages at lightning speed without triggering Gmail API rate limits.

---

## ✨ Features
1. **Local SQLite Caching**: Syncs email headers (subject, sender, date, size, labels) locally. Queries take milliseconds.
2. **Top Senders Analytics**: Identifies which senders send you the most emails (e.g. newsletters, notifications) so you can clean them up in bulk.
3. **Advanced Explorer**: Search, filter by category/unread status, and sort by date, size, or sender.
4. **Auto-Clean Rules Engine**: Define rules (e.g. "delete emails from `*@linkedin.com` older than 30 days") with:
   - **Dry Run**: Check exactly how many emails are affected and preview them before running.
   - **On-Demand Application**: Run rules individually or all at once.
5. **Real-time Syncing**: Visual progress bar using Server-Sent Events (SSE).

---

## 🚀 Setup Instructions

### Step 1: Create a Google Cloud Project & Enable Gmail API
1. Open the [Google Cloud Console](https://console.cloud.google.com/).
2. Click **Select a project** (top left) and click **New Project**. Name it `InboxClean`.
3. In the search bar at the top, search for **Gmail API** and click **Enable**.

### Step 2: Configure OAuth Consent Screen
1. In the left sidebar, navigate to **APIs & Services** > **OAuth consent screen**.
2. Select **User Type: External** and click **Create**.
3. Fill in the required fields:
   - **App name**: `InboxClean`
   - **User support email**: *Select your Gmail address*
   - **Developer contact information**: *Enter your email*
4. Click **Save and Continue**.
5. On the **Scopes** page, click **Add or Remove Scopes**.
6. Manually copy-paste or find the following scopes and check them:
   - `https://www.googleapis.com/auth/gmail.modify` (Allows archiving, marking read, and trashing messages)
   - `https://www.googleapis.com/auth/gmail.labels` (Allows managing labels)
7. Click **Save and Continue**.
8. On the **Test Users** page, click **+ Add Users** and **enter your own Gmail address**.
   > [!IMPORTANT]
   > Since your Google Cloud app is in "Testing" mode, only users in this list can log in. If you skip this, you will receive a `403 Access Blocked: App not verified` error.
9. Click **Save and Continue** and review the summary.

### Step 3: Create OAuth 2.0 Credentials
1. Navigate to **APIs & Services** > **Credentials** in the left sidebar.
2. Click **+ Create Credentials** at the top and select **OAuth client ID**.
3. Select **Application type: Web application**.
4. In the **Authorized redirect URIs** section, click **+ Add URI** and enter:
   ```text
   http://localhost:3000/oauth2callback
   ```
5. Click **Create**.
6. A popup will show your Client ID and Client Secret. Click **Download JSON** (or close the popup and click the download icon next to your newly created Client ID in the list).
7. Rename the downloaded file to exactly **`credentials.json`**.
8. Place this `credentials.json` file in the root directory of this project:
   ```text
   /run/media/zajferx/Data/dev/The-No-hands-Company/projects/Testing/email-client/credentials.json
   ```

---

## 🏃 Running the Application

1. Make sure you are in the project folder:
   ```bash
   cd /run/media/zajferx/Data/dev/The-No-hands-Company/projects/Testing/email-client
   ```
2. Start the local server:
   ```bash
   npm run start
   ```
   *For development/auto-restarts, you can run:*
   ```bash
   npm run dev
   ```
3. Open your browser and navigate to:
   ```text
   http://localhost:3000
   ```
4. Click the **Authorize InboxClean** button to log in with your Gmail account. Once authorized, click the **Sync Inbox** button in the sidebar to download and cache your email metadata!
