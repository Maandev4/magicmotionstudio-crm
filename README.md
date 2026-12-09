# Magic Motion Studio CRM

Standalone, private, mobile-first PWA Studio CRM served at `https://crm.magicmotionstudio.com`. Completely isolated from the public marketing site (`magicmotionstudio-web`).

## Features
- Private admin login (scrypt + HMAC-SHA256 30-day HttpOnly Secure cookie + per-IP brute-force protection)
- Automatic lead intake via `POST /api/webhooks/lead` (from `magicmotionstudio.com/api/contact`) and `POST /api/webhooks/calendly`
- Today's follow-up action queue, 7-stage Kanban pipeline, and lead detail drawer
- 2-way `info@magicmotionstudio.com` Hostinger IMAP/SMTP inbox with 1-tap studio quote templates and Convert-to-Lead
- Revenue and SEO landing-page attribution analytics
- Installable mobile PWA (`crm-manifest.json`, `crm-sw.js`) + VAPID Web Push lock-screen alerts
- Always non-indexable (`X-Robots-Tag: noindex, nofollow, noarchive` + `robots.txt` `Disallow: /`)

## Deploy on Vercel
1. Import this private repo into Vercel.
2. Add the environment variables from `.env.example`.
3. Attach custom domain `crm.magicmotionstudio.com` in Vercel and point the `crm` CNAME record in Hostinger DNS.
