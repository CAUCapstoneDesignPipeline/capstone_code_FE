#!/usr/bin/env python3
"""Refuse a browser bundle that carries credentials or internal AI configuration."""
from pathlib import Path
import re


def scan_bundle(directory):
    # Defense in depth: the Docker build has an explicit source allowlist and no secret build args.
    patterns = [rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
                rb'AIza[0-9A-Za-z_-]{35}', rb'gh[pousr]_[0-9A-Za-z]{30,}',
                rb'AI_SERVICE_TOKEN', rb'GOOGLE_APPLICATION_CREDENTIALS',
                rb'https?://[^\s"\x27]+:8443(?:/|\b)']
    files = list(Path(directory).rglob('*.js'))
    if not files:
        raise ValueError('No browser JavaScript bundle was found')
    for path in files:
        content = path.read_bytes()
        if any(re.search(pattern, content) for pattern in patterns):
            raise ValueError('Forbidden credential or internal AI configuration in browser bundle')


if __name__ == '__main__':
    try:
        scan_bundle('dist')
    except ValueError:
        raise SystemExit('Browser bundle validation failed; details suppressed') from None
