#!/usr/bin/env -S uv run --quiet --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["requests", "pyjwt"]
# ///
"""Maintainer tool: put MyEyes! on addons.mozilla.org (the listed channel) through AMO's API v5.

    amo_submit.py status                       what AMO has: add-on state, versions, previews
    amo_submit.py listing [--dry-run] [--slug S]
                                               apply amo/listing.json, description.md and PRIVACY.md; the
                                               slug is left alone unless listing.json or --slug names one
    amo_submit.py icon [--dry-run]             upload only the icon named in amo/listing.json (`listing`
                                               would also recreate the screenshots)
    amo_submit.py privacy [--dry-run]          apply only PRIVACY.md (same reason)
    amo_submit.py description [--dry-run]      apply only amo/description.md, printing the text it replaces
    amo_submit.py submit PACKAGE.zip --source SOURCE.zip --release-notes "..."
                          [--validate-only]    upload, wait for AMO's validation, create the listed
                                               version with the source and the reviewer notes

The API key (JWT issuer and secret) comes from WEB_EXT_API_KEY / WEB_EXT_API_SECRET, the same
variables web-ext reads; keep them in a password manager and inject them with `op run` or similar,
never on the command line. `submit --validate-only` uploads the package to the listed channel and
prints AMO's verdict without creating a version, so it burns no version number.

What the listing is made of: `amo/listing.json` (fields), `amo/description.md`, `PRIVACY.md`
(the privacy policy text), `amo/approval-notes.md` (for the reviewers, with the build steps; AMO takes
3000 characters at most and `submit` checks that before it uploads) and
`amo/screenshots/`. The source archive is `git archive --format=zip --prefix=myeyes-<version>/
-o SOURCE.zip v<version>`; the package is `web-ext build` of `build/release/firefox`.

Last step of a release: once AMO shows the version `public`, add it to `docs/updates.json`, with the
version's `file.url` as `update_link` and its `file.hash` as `update_hash` (both are in
https://addons.mozilla.org/api/v5/addons/addon/myeyes-dark-mode/versions/), and merge that to main,
which publishes it (Pages caches it about 10 minutes). A Firefox whose policy sets `update_url` to
that file (adr/0004) asks it instead of AMO and finds no update until then.
"""
import argparse
import json
import os
import re
import sys
import time
import uuid
from pathlib import Path

BASE = "https://addons.mozilla.org/api/v5/"
ROOT = Path(__file__).resolve().parent.parent
APPROVAL_NOTES_LIMIT = 3000  # characters, not bytes: AMO refuses longer notes for the reviewers


def translated(text, locale, existing=None):
    """A translated-field value: `text` for `locale`, and null for every other locale AMO still holds.

    AMO keeps one value per locale and a PATCH only touches the locales it names, so the translations
    copied from an old manifest (some still said "Dark Reader") would survive without the nulls.
    """
    value = {other: None for other in (existing or {}) if other != locale}
    value[locale] = text
    return value


LIST_ITEM = re.compile(r"\s*([-*]|\d+\.)\s")
AUTOLINK = re.compile(r"<(https?://[^\s<>]+)>")


def for_amo(text):
    """Markdown as AMO renders it: no headings (the whole line is dropped), and a list needs a blank line.

    AMO converts descriptions and privacy policies with Python-Markdown and then keeps a few tags
    (strong, code, a, ul, ol, li, ...). So a heading becomes a bold paragraph, and a list that
    follows a paragraph line directly gets the blank line Python-Markdown wants. It also escapes
    the `<` of an `<https://…>` autolink first, so both brackets show as text: the bare URL is
    left for AMO to link.
    """
    lines = []
    for line in AUTOLINK.sub(r"\1", text).strip().splitlines():
        heading = re.match(r"#{1,6}\s+(.*)", line)
        if heading:
            lines += ["", f"**{heading.group(1)}**", ""]
            continue
        if LIST_ITEM.match(line) and lines and lines[-1].strip() and not LIST_ITEM.match(lines[-1]):
            lines.append("")
        lines.append(line)
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def addon_payload(listing, description, existing):
    """The PATCH body for the add-on from amo/listing.json, amo/description.md and AMO's current state."""
    loc = listing["locale"]
    body = {
        "default_locale": loc,
        "summary": translated(listing["summary"], loc, existing.get("summary")),
        "description": translated(for_amo(description), loc, existing.get("description")),
        "categories": listing["categories"],
        "homepage": translated(listing["homepage"], loc, (existing.get("homepage") or {}).get("url")),
        "support_url": translated(listing["support_url"], loc, (existing.get("support_url") or {}).get("url")),
    }
    if listing.get("slug"):
        body["slug"] = listing["slug"]
    return body


def policy_payload(policy, locale):
    """The PATCH body for the add-on's eula_policy from PRIVACY.md."""
    return {"privacy_policy": translated(for_amo(policy), locale)}


def checked_approval_notes(text):
    """The reviewer notes as `version_payload` sends them; exits when AMO would refuse them as too long."""
    notes = text.strip()
    if len(notes) > APPROVAL_NOTES_LIMIT:
        sys.exit(f"amo/approval-notes.md has {len(notes)} characters and AMO takes {APPROVAL_NOTES_LIMIT}: "
                 f"trim {len(notes) - APPROVAL_NOTES_LIMIT} before the upload")
    return notes


def version_payload(listing, upload_uuid, approval_notes, release_notes):
    """The POST body that turns an upload into a listed version."""
    return {
        "upload": upload_uuid,
        "license": listing["license"],
        "compatibility": listing["compatibility"],
        "approval_notes": approval_notes.strip(),
        "release_notes": {listing["locale"]: release_notes},
    }


class Amo:
    def __init__(self):
        import requests

        self.http = requests.Session()

    def _token(self):
        import jwt

        now = int(time.time())
        claims = {"iss": os.environ["WEB_EXT_API_KEY"], "jti": str(uuid.uuid4()), "iat": now, "exp": now + 240}
        return jwt.encode(claims, os.environ["WEB_EXT_API_SECRET"], algorithm="HS256")

    def call(self, method, path, **kwargs):
        response = self.http.request(
            method, BASE + path, headers={"Authorization": f"JWT {self._token()}"}, timeout=300, **kwargs)
        if not response.ok:
            sys.exit(f"AMO {method} {path}: HTTP {response.status_code}\n{response.text[:2000]}")
        return response.json() if response.content else {}


def load_listing():
    return json.loads((ROOT / "amo" / "listing.json").read_text())


def cmd_status(amo, listing):
    guid = listing["guid"]
    addon = amo.call("GET", f"addons/addon/{guid}/")
    for key in ("slug", "status", "categories", "support_url", "homepage", "has_privacy_policy", "icons",
                "current_version"):
        print(f"{key}: {json.dumps(addon.get(key), ensure_ascii=False)[:300]}")
    for key in ("summary", "description"):
        print(f"{key} locales: {sorted(k for k, v in (addon.get(key) or {}).items() if v)}")
    print("previews:", [(p["position"], (p["caption"] or {}).get("en-US")) for p in addon["previews"]])
    for v in amo.call("GET", f"addons/addon/{guid}/versions/?filter=all_with_unlisted")["results"]:
        print(f"version {v['version']} channel={v['channel']} file.status={v['file']['status']} "
              f"source={'yes' if v.get('source') else 'no'}")


def put_icon(amo, listing):
    with open(ROOT / listing["icon"], "rb") as icon:
        return amo.call("PATCH", f"addons/addon/{listing['guid']}/", files={"icon": icon})


def cmd_icon(amo, listing, dry_run):
    """Upload only the listing icon: `listing` would also delete and recreate the screenshots."""
    path = ROOT / listing["icon"]
    print(f"{'would upload' if dry_run else 'uploading'} {path} ({path.stat().st_size} bytes) as the icon of {listing['guid']}")
    if not dry_run:
        addon = put_icon(amo, listing)
        print("icon applied; AMO now lists", json.dumps(addon.get("icons")))


def cmd_privacy(amo, listing, dry_run):
    """Upload only the privacy policy: `listing` would also delete and recreate the screenshots."""
    body = policy_payload((ROOT / "PRIVACY.md").read_text(), listing["locale"])
    if dry_run:
        print(json.dumps(body, indent=2, ensure_ascii=False))
        return
    amo.call("PATCH", f"addons/addon/{listing['guid']}/eula_policy/", json=body)
    print("privacy policy applied")


def cmd_description(amo, listing, dry_run):
    """Upload only amo/description.md: `listing` would also recreate the screenshots and upload this tree's PRIVACY.md."""
    path, loc = f"addons/addon/{listing['guid']}/", listing["locale"]
    text = for_amo((ROOT / "amo" / "description.md").read_text())
    if dry_run:
        print(text)
        return
    live = amo.call("GET", path)["description"]
    print("replacing:", json.dumps(live, ensure_ascii=False))  # the way back, should it be needed
    amo.call("PATCH", path, json={"description": translated(text, loc, live)})
    print("description applied")


def cmd_listing(amo, listing, dry_run):
    guid, loc = listing["guid"], listing["locale"]
    addon = amo.call("GET", f"addons/addon/{guid}/")
    description = (ROOT / "amo" / "description.md").read_text()
    body = addon_payload(listing, description, addon)
    policy = policy_payload((ROOT / "PRIVACY.md").read_text(), loc)
    if dry_run:
        print(json.dumps({"addon": body, "eula_policy": policy,
                          "icon": listing["icon"], "screenshots": listing["screenshots"]}, indent=2, ensure_ascii=False))
        return
    amo.call("PATCH", f"addons/addon/{guid}/", json=body)
    amo.call("PATCH", f"addons/addon/{guid}/eula_policy/", json=policy)
    put_icon(amo, listing)
    for preview in addon["previews"]:
        amo.call("DELETE", f"addons/addon/{guid}/previews/{preview['id']}/")
    ids = []
    for shot in listing["screenshots"]:
        with open(ROOT / shot["file"], "rb") as image:
            ids.append(amo.call("POST", f"addons/addon/{guid}/previews/", files={"image": image})["id"])
    # On the first run two of four captions and all positions were lost. Probably AMO's background
    # resize saves the preview again over a caption set before it finishes: wait for the sizes, patch.
    for _ in range(60):
        done = {p["id"] for p in amo.call("GET", f"addons/addon/{guid}/")["previews"] if p["image_size"]}
        if done.issuperset(ids):
            break
        time.sleep(5)
    for position, (preview_id, shot) in enumerate(zip(ids, listing["screenshots"])):
        amo.call("PATCH", f"addons/addon/{guid}/previews/{preview_id}/",
                 json={"caption": {loc: shot["caption"]}, "position": position})
    print("listing applied")


def cmd_submit(amo, listing, args):
    guid = listing["guid"]
    notes = checked_approval_notes((ROOT / "amo" / "approval-notes.md").read_text())  # before any upload
    with open(args.package, "rb") as package:
        upload = amo.call("POST", "addons/upload/", data={"channel": "listed"}, files={"upload": package})
    print("uploaded", upload["uuid"])
    while not upload["processed"]:
        time.sleep(5)
        upload = amo.call("GET", f"addons/upload/{upload['uuid']}/")
    for message in (upload.get("validation") or {}).get("messages", []):
        print(f"  {message['type']}: {message.get('message')} ({message.get('id')})")
    if not upload["valid"]:
        sys.exit("AMO says the upload is not valid; no version created")
    print("valid; version", upload.get("version"))
    if args.validate_only:
        return
    version = amo.call("POST", f"addons/addon/{guid}/versions/",
                       json=version_payload(listing, upload["uuid"], notes, args.release_notes))
    with open(args.source, "rb") as source:
        version = amo.call("PATCH", f"addons/addon/{guid}/versions/{version['id']}/", files={"source": source})
    print(f"version {version['version']} created, channel {version['channel']}, source {version.get('source')}")


def main():
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("status")
    p = sub.add_parser("listing")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--slug", help="the URL name on AMO; it must be free, or the whole PATCH fails")
    p = sub.add_parser("icon")
    p.add_argument("--dry-run", action="store_true")
    p = sub.add_parser("privacy")
    p.add_argument("--dry-run", action="store_true")
    p = sub.add_parser("description")
    p.add_argument("--dry-run", action="store_true")
    p = sub.add_parser("submit")
    p.add_argument("package")
    p.add_argument("--source", required=True)
    p.add_argument("--release-notes", required=True)
    p.add_argument("--validate-only", action="store_true")
    args = parser.parse_args()
    listing = load_listing()
    if getattr(args, "slug", None):
        listing["slug"] = args.slug
    amo = Amo()
    if args.command == "status":
        cmd_status(amo, listing)
    elif args.command == "icon":
        cmd_icon(amo, listing, args.dry_run)
    elif args.command == "privacy":
        cmd_privacy(amo, listing, args.dry_run)
    elif args.command == "description":
        cmd_description(amo, listing, args.dry_run)
    elif args.command == "listing":
        cmd_listing(amo, listing, args.dry_run)
    else:
        cmd_submit(amo, listing, args)


if __name__ == "__main__":
    main()
