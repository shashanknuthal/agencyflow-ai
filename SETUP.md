# Legacy Node application

This guide applies only to the root Node application. For the newer platform, use [the README](README.md). The legacy scheduler can contact real recipients when linked. Use synthetic data, an isolated development machine and no linked accounts for evaluation.

## Local startup

From a fresh checkout, run `npm ci` and `npm start` with Node.js 22 or later. The root scripts include optional macOS login automation. Do not install it for a test run. Existing installations may already run in the background.

## First-time setup (10 minutes)
1. Open http://localhost:4000 **on this Mac** → create your account (your WhatsApp number + a password). You're an admin.
2. **Settings** → the founder's number in "Also notify", morning summary time.
3. **Team** → add the founder and each designer / video editor with their WhatsApp number (with country code).
   Open each person → **Set password** → arrange private onboarding.
4. **Clients** → add each client: WhatsApp number (or group id), Instagram handle, and their **guidelines** — these get attached to every brief automatically.
5. **WhatsApp** → *Link WhatsApp* → scan the QR from your phone (Settings → Linked devices). Once linked, *Show chats & group ids* lets you copy a client group's id into the client.
6. **Calendar** → *Plan a month…* to drop in placeholder posts, then open each one and write the brief + caption and assign a designer.

## Who sees what
| Person | Logs in with | Sees |
|---|---|---|
| Founder / co-founder | WhatsApp number + password | Everything: approvals, calendar, clients, settings |
| Designer / video editor | WhatsApp number + password | Only **My tasks**: their briefs, due dates, client guidelines, feedback, reference files, and a button to upload full-quality work |

## Intended automation flow
| Step | What happens | Who does it |
|---|---|---|
| Brief | Sent to the designer on WhatsApp 7 days before their due date (due = posting date − 15 days), with client guidelines + reference files | Bot |
| Delivery | Designer sends the file on WhatsApp with the code, e.g. `#AB23`. No code + only one open task → matched automatically; otherwise the bot asks which task | Designer |
| Your approval | You get the file on WhatsApp. Reply `ok AB23` or `redo AB23 make logo bigger` — or tap Approve on the Today page | **You** |
| Client approval | Sent to the client, one item at a time per client to help match replies. "Approved / 👍 / looks good" → scheduled. Change requests go straight to the designer and you get a copy. Unclear replies come to you | Bot |
| Follow-ups | Designers reminded the day before / on / after due date. Clients nudged after 48h of silence (max 2 times). Check quiet-hour settings before use | Bot |
| Posting | At posting time: auto-published to Instagram (if set up), otherwise you get the final files + caption on WhatsApp ready to post. Reply `posted AB23` | Bot / you |
| Morning summary | Every morning: what to approve, what to post, what's late, what's waiting on clients, what's behind the 15-day buffer | Bot |

### WhatsApp commands (send to yourself / the bot)
`ok CODE` · `redo CODE notes` · `approved CODE` (client OK'd elsewhere) · `posted CODE` · `status CODE` · `today` · `help`

## Integration boundaries

The WhatsApp adapter uses the unofficial whatsapp-web.js library. Leave it unlinked during tests and review provider requirements before operational use. The Instagram adapter requires separate authorization, approved account access and reachable media. Leave automatic publishing disabled during evaluation.

The local process must stay running for scheduled tasks. Keep the database, uploads and provider state private. The data directory is excluded from version control. Back it up independently before upgrading.
