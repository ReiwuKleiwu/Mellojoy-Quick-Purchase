# Security Policy

## Reporting a vulnerability

Do not open a public issue containing exploit details, checkout URLs, Discord Webhook URLs, backup files, order information, or other private data.

If GitHub private vulnerability reporting is enabled, use the repository's **Security → Report a vulnerability** flow. Otherwise contact the repository maintainer privately through GitHub.

## Data handling

- Treat full backups, performance exports, checkout URLs, Discord Webhook URLs, purchase-session state, and diagnostic logs as private data.
- Do not commit raw backups or live-session exports to this public repository.
- Before sharing diagnostic data, remove checkout paths, authentication material, account details, and unrelated browsing information.
- Never paste secrets into issues, pull requests, CI logs, or commit messages.
- If an exposed checkout URL or credential may still be usable, treat it as compromised and invalidate it through the originating service where possible.

## Supported security boundary

Mellojoy Quick Purchase is a browser extension for product detection and checkout navigation. It must not automate final order submission or payment, bypass queues, CAPTCHA, purchase limits, or access controls.

Security fixes must preserve strict product identity, exact Variant ID checks, fresh availability checks, empty-cart baseline, single Cart Add attempt, uncertainty lock, and complete cart read-back verification.
