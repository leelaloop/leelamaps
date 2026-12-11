"""Bulk invitation email: pure helpers (no Flask, no DB), so they can be tested alone.

This module owns the rules that make a bulk send safe to run:

  * which addresses are accepted (normalize_email, parse_contacts_csv),
  * what a message may say (validate_template / render: a fixed set of
    placeholders, never str.format, so a body cannot reach into objects),
  * what every message must carry (build_message: an honest From, a visible
    postal address, a visible unsubscribe link and the one-click headers), and
  * how fast it may go (allowance).

Commercial email in the US must identify the sender, carry a physical postal
address, and honor an opt-out promptly (CAN-SPAM). The footer and the headers
are not optional here: build_message refuses to produce a message without them.
"""
import csv
import io
import re
import secrets
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

MAX_ROWS = 5000
MAX_CSV_BYTES = 2_000_000
ALLOWED_PLACEHOLDERS = frozenset({'name', 'first_name', 'organization', 'invite_link'})

_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$")
_PLACEHOLDER_RE = re.compile(r'\{([^{}]*)\}')


def normalize_email(s):
    """Lower-cased address, or '' when it is not a plausible single mailbox."""
    s = (s or '').strip().strip('<>').lower()
    if not s or len(s) > 254 or ' ' in s or ',' in s or ';' in s:
        return ''
    return s if _EMAIL_RE.match(s) and '..' not in s else ''


def new_token():
    return secrets.token_urlsafe(24)


def parse_contacts_csv(text):
    """CSV text -> (rows, errors, duplicates).

    Needs an `email` column; `name`, `organization` and `role` are optional.
    Errors name the CSV line so someone fixing a spreadsheet can find the row,
    and a bad row never blocks a good one."""
    if len(text.encode('utf-8', 'ignore')) > MAX_CSV_BYTES:
        return [], [f'File is over {MAX_CSV_BYTES // 1_000_000} MB'], 0
    reader = csv.DictReader(io.StringIO(text.lstrip('﻿')))
    if not reader.fieldnames:
        return [], ['No header row'], 0
    reader.fieldnames = [(h or '').strip().lower().replace(' ', '_') for h in reader.fieldnames]
    if 'email' not in reader.fieldnames:
        return [], ['Header must include an email column'], 0
    rows, errors, seen, dups = [], [], set(), 0
    for n, raw in enumerate(reader, start=2):
        if n - 1 > MAX_ROWS:
            errors.append(f'Stopped at {MAX_ROWS} rows')
            break
        if not any((v or '').strip() for v in raw.values() if isinstance(v, str)):
            continue
        email = normalize_email(raw.get('email'))
        if not email:
            errors.append(f'Line {n}: "{(raw.get("email") or "").strip()[:60]}" is not a valid email address')
            continue
        if email in seen:
            dups += 1
            continue
        seen.add(email)
        rows.append({
            'email': email,
            'name': (raw.get('name') or '').strip()[:120],
            'organization': (raw.get('organization') or '').strip()[:160],
            'role': (raw.get('role') or '').strip()[:120],
        })
    return rows, errors, dups


def validate_template(text):
    """Names of any placeholders that are not allowed (empty list = fine)."""
    return sorted({m for m in _PLACEHOLDER_RE.findall(text or '') if m not in ALLOWED_PLACEHOLDERS})


def render(text, contact, invite_link=''):
    """Fill {name}, {first_name}, {organization}, {invite_link}. Plain regex
    substitution of a fixed set; anything else is left as written."""
    name = (contact.get('name') or '').strip()
    vals = {
        'name': name or 'there',
        'first_name': name.split()[0] if name else 'there',
        'organization': contact.get('organization') or 'your organization',
        'invite_link': invite_link or '',
    }
    return _PLACEHOLDER_RE.sub(lambda m: vals.get(m.group(1), m.group(0)), text or '')


def footer(why, unsub_url, postal_address):
    """The block every message carries. Refuses to build without an address."""
    if not (postal_address or '').strip():
        raise ValueError('postal address is required in every commercial email')
    if not unsub_url:
        raise ValueError('unsubscribe link is required')
    return (f"\n--\nYou're receiving this because {why.strip().rstrip('.')}.\n"
            f"Don't want these? Unsubscribe: {unsub_url}\n"
            f"{postal_address.strip()}\n")


def _one_line(s, limit=200):
    return re.sub(r'[\r\n]+', ' ', s or '').strip()[:limit]


def build_message(*, from_name, from_email, to_email, subject, body, why, unsub_url,
                  postal_address, reply_to=None, to_name=''):
    """A ready-to-send EmailMessage: plain text, honest From, footer, and the
    List-Unsubscribe / one-click headers that Gmail and Yahoo require of bulk
    senders. Raises ValueError rather than sending something non-compliant."""
    if not normalize_email(from_email) or not normalize_email(to_email):
        raise ValueError('bad from or to address')
    if not _one_line(subject):
        raise ValueError('subject is required')
    msg = EmailMessage()
    msg['Subject'] = _one_line(subject)
    msg['From'] = f'"{_one_line(from_name, 80).replace(chr(34), "")}" <{from_email}>'
    msg['To'] = f'"{_one_line(to_name, 80).replace(chr(34), "")}" <{to_email}>' if to_name else to_email
    if reply_to and normalize_email(reply_to):
        msg['Reply-To'] = reply_to
    msg['Date'] = formatdate(localtime=True)
    msg['Message-ID'] = make_msgid(domain=from_email.split('@')[-1])
    msg['List-Unsubscribe'] = f'<{unsub_url}>'
    msg['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click'
    msg['Precedence'] = 'bulk'
    msg.set_content(body.rstrip() + '\n' + footer(why, unsub_url, postal_address))
    return msg


def allowance(sent_last_hour, sent_today, per_hour, daily_cap):
    """How many more messages this sender may send right now."""
    return max(0, min(per_hour - sent_last_hour, daily_cap - sent_today))
