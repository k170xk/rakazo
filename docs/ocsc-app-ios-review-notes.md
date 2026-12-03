# OCSC Intelligence Capacitor iOS — App Review notes draft

Copy the filled sections into App Store Connect → App Review Information.
Keep real review credentials only in App Store Connect; do not commit them.

## 1. Screen recording

**Demo video URL**: `[paste physical-device recording URL]`

Recorded on a physical iPhone. The recording must start at launch and show:

- Sign-in with the isolated email/password review account on `computer.ocsc.me` (tap **Admin sign in** at the bottom of the sign-in screen)
- Opening **Project Assistant (Demo)** or **Site Notes Helper (Demo)** and sending a message
- Opening and sharing one of the fictional sample files (`Harbourfront-Footbridge-Checklist.md` or `Harbourfront-Site-Inspection-Notes.md`) via native Quick Look / share sheet
- Attaching a photo (camera or library permission prompt)
- Optional notifications permission prompt (Enable notifications dialogue)
- Account → Delete account entry point (do not complete deletion on the shared review account)
- AI data-sharing consent: send a first message so the named-provider Allow / Not now dialogue appears; optionally open Account → AI data sharing and show Withdraw

## 2. App purpose

**What problem does this app solve?**
OCSC staff need a private, always-available assistant for team work: chatting with configured agents, attaching files, receiving completion alerts, and opening downloads without leaving the secure OCSC environment.

**What value does it provide?**
OCSC Intelligence is the native iOS shell for the organisation’s private agent workspace. Beyond the website, the app provides system Microsoft sign-in (Safari authentication session with associated domains), OneSignal push for run completion and approvals, native Quick Look / share-sheet file handling, keyboard-safe chat layout, and camera / microphone / photo-library access for attachments and voice.

## 3. Access instructions and test credentials

1. Launch OCSC Intelligence.
2. On the sign-in screen, staff use **Continue with Evolve**; for App Review, tap the **Admin sign in** link at the bottom of the screen to reveal the email and password fields and sign in with the review credentials below (no MFA required).
3. After sign-in, the account opens in its private **Personal** workspace with two fictional demo assistants (**Project Assistant (Demo)** and **Site Notes Helper (Demo)**) and two fictional sample files (`Harbourfront-Footbridge-Checklist.md` and `Harbourfront-Site-Inspection-Notes.md`).
4. Open **Project Assistant (Demo)** and send a short message (for example, "Summarise the sample footbridge checklist"). On the first AI request after a clean install (or after Account → AI data sharing → Withdraw all), confirm the named-provider consent dialogue (**Allow** / **Not now**).
5. Tap the attached sample file (`Harbourfront-Footbridge-Checklist.md`) to test native file viewing and sharing (`NativeFiles` Quick Look / share sheet).
6. Attach an image from the camera or photo library when prompted.
7. If offered, enable notifications from the in-app dialogue.
8. Open **Account** settings to confirm **AI data sharing** withdrawal and **Delete account** are available.
9. Do not complete account deletion unless you want the review account removed; if tested, let us know or we will re-provision it cleanly.

**Test account**

- Username: `[review email — e.g. app-review@ocsc.me; enter real value in App Store Connect only]`
- Password: `[review password — store only in App Store Connect]`
- Notes: Pre-provisioned isolated review account with zero access to internal OCSC / Evolve data, capped monthly AI spend, and fictional demo workspace content. Account remains active through `[date at least 2 weeks after submission]`. Billing is disabled and public sign-ups are closed (`SIGNUPS_ENABLED=false`). Staff sign in via Evolve Microsoft SSO; the email/password form is available via **Admin sign in** at the bottom of the same screen for the review account.

**Feature flags / gated features**
No review-only bait-and-switch flags. The isolated review account runs the same production app UI against `https://computer.ocsc.me` with server-enforced isolation from internal company/Evolve data and capped usage. Any remote configuration that changes user-visible features for this build must be reachable by the review account and listed here before submission.

## 4. External services

| Service | Purpose |
| --- | --- |
| Evolve (`evolve.ocsc.me`) | Organisation SSO entry |
| Microsoft identity | Staff authentication |
| Supabase Auth host | Session / auth callbacks allowed in the Capacitor web view |
| OCSC API / web (`computer.ocsc.me`) | App UI, agent runs, account management |
| Configured model / voice / memory providers | Process prompts, attachments, and voice when the account uses them |
| OneSignal | Push notification delivery |
| Apple Push Notification service | Device push transport |

Third-party AI recipients that receive personal content are named in the privacy policy and in the Capacitor in-app consent flow before the first request (Guideline 5.1.2(i)). Account → AI data sharing lets the reviewer withdraw permission.

## 5. Regional differences

This app is intended to function consistently for OCSC staff across regions where it is distributed. If China mainland distribution is enabled, remove banned AI brand terms from all metadata locales or exclude that storefront.

## 6. Regulated industry documentation

Not applicable. This is an internal productivity / AI assistant app, not a medical device, VPN, gambling, or finance product.

## Reviewer notes — native value (Guideline 4.2)

Please note the native capabilities that go beyond a Safari bookmark:

- `SystemSignIn` uses `ASWebAuthenticationSession` with `webcredentials:computer.ocsc.me`
- `NativeFiles` downloads over HTTPS and presents Quick Look / share sheet
- OneSignal push with production APNs entitlement
- Camera, microphone, and photo-library usage strings for attachments and voice
- Capacitor keyboard resize so the composer stays visible
