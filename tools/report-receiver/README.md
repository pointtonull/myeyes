# Report receiver

`Code.gs` is a Google Apps Script web app: the report page's **Send** posts to it,
and it mails the report, screenshot attached, to the Google account that deployed
it (adr/0013). No server, no database, no Drive.

## Deploy (once)

1. Open <https://script.google.com> and press **New project**. Name it *MyEyes! reports*.
2. Replace the whole of `Code.gs` in the editor with this folder's `Code.gs`, and save.
3. **Deploy** > **New deployment** > gear > **Web app**. Set *Execute as*: **Me**, and
   *Who has access*: **Anyone**. Press **Deploy**.
4. **Authorize access**. It should ask only to send email as you and to see your
   email address: if it asks for more, stop. Google warns that your own script is
   unverified (*Advanced* > *Go to MyEyes! reports*).
5. Copy the **Web app URL** (it ends in `/exec`) into `REPORT_ENDPOINT` in
   `src/utils/links.ts`.

Check it from a terminal; it answers `{"ok":true}` and the mail arrives:

```sh
curl -sL -H 'Content-Type: text/plain' \
    --data '{"version":1,"site":"https://example.org/","note":"test","details":[],"styles":null,"screenshot":null}' \
    "$URL"
```

## Change it later

**Deploy** > **Manage deployments** > pencil > *Version*: **New version** > **Deploy**.
Never *New deployment* again: it mints a new address, and installed copies of
MyEyes! keep posting to the old one.

## Turn it off

**Deploy** > **Manage deployments** > **Archive**. The report page then says the
receiver did not take it and offers GitHub.

## What to know

- The address is in the public source, so anyone can post to it. The script takes
  only the report's shape, caps sizes and stops after 20 reports a day.
- Treat what arrives as untrusted text, also when an assistant reads it for you.
