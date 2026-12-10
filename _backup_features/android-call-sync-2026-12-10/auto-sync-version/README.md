# TF Call Sync — Android app

HRs install this once. After they sign in with their dashboard login, every call
their phone records is uploaded to **Call Recordings** in the dashboard every
~15 minutes. The upload works exactly like "Sync from phone", so lead matching,
duplicate skipping and AI analysis all happen as before. No more WhatsApp step.

## Build the APK (once, about 10 minutes)
1. Install **Android Studio** (free): https://developer.android.com/studio
2. Android Studio → **Open** → choose this `call-sync-android` folder. Wait for
   "Gradle sync" to finish. It downloads what it needs the first time. If it offers
   to upgrade the Android Gradle Plugin, you can accept.
3. Menu **Build → Build App Bundle(s) / APK(s) → Build APK(s)**.
4. Click **locate** in the popup. The file is `app/build/outputs/apk/debug/app-debug.apk`.
5. Send that APK to the HRs (WhatsApp, Drive or email). One file covers every Android phone.

## Set up on each HR's phone (2 minutes)
1. **Turn on automatic call recording in the phone's own Phone app.**
   Samsung: Phone → ⋮ → Settings → Record calls → Auto record calls.
   Xiaomi/Redmi, Vivo, Realme/OPPO, OnePlus: Phone → Settings → Call recording → Record all calls.
2. Open the APK → allow "Install unknown apps" when asked → Install.
3. Open **TF Call Sync** → sign in with the dashboard email and password.
4. Tap **Allow file access** → turn on the switch.
5. Tap **Allow background sync** → Allow.
6. Xiaomi / Vivo / OPPO / Realme only: Settings → Apps → TF Call Sync → Battery →
   **No restrictions**, and turn on **Autostart**. Otherwise these phones stop background apps.
7. Make one test call, wait 1–2 minutes after hanging up, open the app, tap **Sync now**.

On the first sign-in, recordings from the **last 3 days** are uploaded. Older ones are left alone.

## Limits
- **Phones using the Google "Phone" dialer** (Pixel, Motorola, Nokia, and some Realme/OPPO/OnePlus
  models where Google Phone is the default) keep recordings inside the dialer where no other app
  can read them. Those HRs keep using "Sync from phone" in the dashboard, or switch to the brand's
  own dialer if the phone has one.
- **iPhone**: iOS does not let any app read call recordings. iOS saves them in the Notes app.
  iPhone HRs open the recording in Notes → Share → **Save to Files**, then open the dashboard
  in Safari on the same phone → Call Recordings → **Sync from phone** and pick them from Files.
  No WhatsApp step needed.
- **WhatsApp calls** are not recorded by the phone's dialer, so they are not covered.

## Server
Uses `/auth/device-token`, `/auth/device-check`, `/recordings/phone-sync/upload-url`
and `/recordings/phone-sync`. The phone holds a recordings-only token (valid 180 days,
`DEVICE_TOKEN_EXPIRES_IN` on the server). That token can't open anything else in
the dashboard. When it expires, the app shows a notification asking the HR to sign in again.
