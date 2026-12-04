"""Fail if any git-tracked (or staged) file contains something that looks like a real secret.
Used by the Kiro hook .kiro/hooks/secret-scan-on-save.json and before every push.
Usage: python scripts/secret_scan.py      (exit 1 and a list of file:line on a finding; never prints the value)
"""
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PATTERNS = {
    "database URL with password": re.compile(r"postgres(?:ql)?(?:\+asyncpg)?://[^:\s/'\"]+:(?!PASSWORD@|password@|\$\{|\[)[^@\s'\"]{6,}@"),
    "Supabase host": re.compile(r"\b[a-z0-9]{20}\.supabase\.co\b|pooler\.supabase\.com"),
    "Resend API key": re.compile(r"\bre_[A-Za-z0-9]{20,}"),
    "GitHub token": re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}"),
    "Vercel/Cloudflare token": re.compile(r"\b(?:vercel_|cf_)[A-Za-z0-9_-]{30,}"),
    "private key": re.compile(r"-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----"),
}
ALLOW = {"scripts/secret_scan.py"}


def tracked_files() -> list[str]:
    out = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard"], cwd=ROOT,
                         capture_output=True, text=True, check=True).stdout
    return [f for f in out.splitlines() if f and f not in ALLOW]


def main() -> int:
    findings = []
    for rel in tracked_files():
        path = ROOT / rel
        if not path.is_file() or path.stat().st_size > 2_000_000 or path.suffix in {".png", ".jpg", ".ico", ".woff2"}:
            continue
        if path.name.startswith(".env") and path.name != ".env.example":
            findings.append(f"{rel}: environment file must not be tracked")
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for n, line in enumerate(text.splitlines(), 1):
            for label, pat in PATTERNS.items():
                m = pat.search(line)
                if m and not re.search(r"@(127\.0\.0\.1|localhost|HOST)[:/]", line):
                    findings.append(f"{rel}:{n}: possible {label}")
    if findings:
        print("Secret scan FAILED:\n  " + "\n  ".join(findings))
        return 1
    print(f"Secret scan passed ({len(tracked_files())} files).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
