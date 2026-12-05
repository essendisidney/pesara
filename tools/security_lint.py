#!/usr/bin/env python3
"""Pre-merge security lint for Pesara. Exits 1 if anything unsafe is found.

Checks:
  1. Every new public table in a migration turns on row-level security in the same file.
  2. Every security-definer function pins search_path, and after all migrations run it is empty ('').
  3. No function is granted to anon unless it is on the allow-list.
  4. No secret-looking strings in the app, website or migrations (service-role keys, M-Pesa/SMS keys, private keys).
  5. The app never uses the service-role key or a secret env var on the client.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
ANON_OK = {"submit_web_lead", "ke_mobile", "contract_by_token", "send_code_by_token", "sign_by_token", "ksh", "maintenance_fee_minor", "nairobi_today",
           "report_client_error",  # trimmed, rate-limited problem reports from phones not yet signed in
           # confirmed deliberate by Sidney on 5 Dec 2026: refused sign-in log and the website track-record panel
           "log_refused_signin", "public_track_record"}
problems: list[str] = []

final_path: dict[str, tuple[str, str]] = {}  # function -> (search_path after the latest migration, file)
for f in sorted((ROOT / "supabase/migrations").glob("*.sql")):
    sql = f.read_text()
    low = sql.lower()
    for m in re.finditer(r"create (?:or replace )?function public\.(\w+)\s*\((.*?)\$\$|alter function public\.(\w+)\s*\([^;]*?set search_path\s*(?:=|to)\s*([^;\n]*)", low, re.S):
        if m.group(1):
            header = m.group(0)
            if "security definer" in header:
                sp = re.search(r"search_path\s*(?:=|to)\s*('[^']*'|\"[^\"]*\"|\w+(?:\s*,\s*\w+)*)", header)
                final_path[m.group(1)] = ((sp.group(1).strip() if sp else "none"), f.name)
            else:
                final_path.pop(m.group(1), None)
        elif m.group(3) in final_path:
            final_path[m.group(3)] = (m.group(4).strip(), f.name)
    for t in re.findall(r"create table (?:if not exists )?public\.(\w+)", low):
        if not re.search(rf"alter table (?:only )?public\.{t}\s+enable row level security", low):
            problems.append(f"{f.name}: table public.{t} created without row-level security")
    for m in re.finditer(r"create (?:or replace )?function public\.(\w+)\s*\((.*?)\$\$", low, re.S):
        header = m.group(0)
        if "security definer" in header and "search_path" not in header:
            problems.append(f"{f.name}: security-definer function {m.group(1)} has no fixed search_path")
    for fn in re.findall(r"grant execute on function public\.(\w+)\s*\([^)]*\)\s+to\s+[^;]*\banon\b", low):
        if fn not in ANON_OK:
            problems.append(f"{f.name}: {fn} granted to anon (not on the allow-list)")

SECRET_PATTERNS = [
    (r"eyJhbGciOi[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS", "Supabase service-role JWT"),
    (r"sb_secret_[A-Za-z0-9_-]{10,}", "Supabase secret key"),
    (r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----", "private key"),
    # Supabase publishable keys (sb_publishable_...) are made to ship in apps, so they are not flagged.
    (r"(?i)(consumer_secret|passkey|api_key|apikey|secret_key)\s*[:=]\s*['\"](?!sb_publishable_)[A-Za-z0-9+/=_-]{16,}['\"]", "hard-coded key"),
    (r"atsk_[a-f0-9]{20,}", "Africa's Talking key"),
    (r"ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}", "GitHub token"),
    (r"vercel_[A-Za-z0-9]{20,}", "Vercel token"),
]
for fn, (path, fname) in sorted(final_path.items()):
    if path not in ("''", '""'):
        problems.append(f"{fname}: security-definer function {fn} ends with search_path {path}; use set search_path = ''")

SCAN_DIRS = ["app/src", "app/public", "web", "supabase/migrations", "supabase/functions", "tools"]
for d in SCAN_DIRS:
    base = ROOT / d
    if not base.exists():
        continue
    for f in base.rglob("*"):
        if not f.is_file() or "node_modules" in f.parts or f.suffix in {".png", ".jpg", ".jpeg", ".ico", ".webp", ".woff", ".woff2", ".ttf"}:
            continue
        if f.name == "security_lint.py":
            continue
        try:
            text = f.read_text(errors="ignore")
        except OSError:
            continue
        for pat, label in SECRET_PATTERNS:
            if re.search(pat, text):
                problems.append(f"{f.relative_to(ROOT)}: looks like a {label}")
        if d.startswith("app/") and re.search(r"SERVICE_ROLE|service_role_key|SUPABASE_SECRET", text):
            problems.append(f"{f.relative_to(ROOT)}: the app references a server-only secret")

if problems:
    print("Security lint FAILED:")
    for p in problems:
        print("  -", p)
    sys.exit(1)
print("Security lint passed.")
