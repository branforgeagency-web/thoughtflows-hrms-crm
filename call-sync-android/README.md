# TF Call Sync — Android app

HRs install this once and sign in with their dashboard login. The app lists the
phone's recent call recordings (newest first). The HR ticks the calls they want and
taps **Sync selected**; those go to **Call Recordings** in the dashboard. Nothing is
uploaded unless the HR picks it. The upload works exactly like "Sync from phone", so
lead matching, duplicate skipping and AI analysis all happen as before. No more
WhatsApp step.

## Build the APK (once, about 10 minutes)
1. Install **Android Studio** (free): https://developer.android.com/studio
2. Android Studio → **Open** → choose this `call-sync-android` folder. Wait for
   "Gradle sync" to finish. It downloads what it needs the first time. If it offers
   to upgrade the Android Gradle Plugin, you can accept.
3. Menu **Build → Build App Bundle(s) / APK(s) → Build APK(s)**.
4. Click **locate** in the popup. The file is `app/build/outputs/apk/debug/app-debug.apk`.
5. Send that APK to the HRs (WhatsApp, Drive or email). One file covers every Android phone.

**Updating phones that already have the app:** build on the same computer as last time and install the
new APK over the old one; the synced list is kept. If the phone says "App not installed", the APK was
signed on another computer: uninstall the old app first.

## Set up on each HR's phone (2 minutes)
1. **Turn on automatic call recording in the phone's own Phone app.**
   Samsung: Phone → ⋮ → Settings → Record calls → Auto record calls.
   Xiaomi/Redmi, Vivo, Realme/OPPO, OnePlus: Phone → Settings → Call recording → Record all calls.
2. Open the APK → allow "Install unknown apps" when asked → Install.
3. Open **TF Call Sync** → sign in with the dashboard email and password.
4. Tap **Allow file access** → turn on the switch.
5. Make one test call, open the app, tick it under **Recent calls**, tap **Sync selected**.

The list shows the last 7 days ("Show older calls" goes back 30). Calls already sent
show a green **Synced** badge.

## How uploading works (from 1.3)
- Ticked calls wait in a queue on the phone and show **Waiting** until the dashboard has them. If the
  internet or the server fails, the app tries again by itself for about 8 hours, then shows the reason
  under the call. Tick it again to retry.
- A call that is still going on, or ended less than a minute ago, can't be ticked yet.
- The server compares file name **and size**. A different call with the same file name is saved as a new
  recording; the complete file of a call that was synced half replaces the half one.
- A call marked **Synced** that is missing in the dashboard: **Edit → Send again**.
- **Add recordings** asks whether the files are WhatsApp or phone calls.
- The server address is built into the app (`DEFAULT_API` in `app/build.gradle.kts`). It is stored on the
  phone only when someone types a different one, so a new APK can move every phone to a new server.

## Limits
- **Phones using the Google "Phone" dialer** (Pixel, Motorola, Nokia, and some Realme/OPPO/OnePlus
  models where Google Phone is the default) keep recordings inside the dialer where no other app
  can read them. Those HRs keep using "Sync from phone" in the dashboard, or switch to the brand's
  own dialer if the phone has one.
- **iPhone**: iOS does not let any app read call recordings. iPhone HRs open the dashboard
  in Safari on the phone → Call Recordings → **Sync from phone** and pick the files directly
  (no WhatsApp needed).
- **WhatsApp calls** are not recorded by the phone's dialer. Add recordings made by another app with
  **Add recordings**.

## Server
Uses `/auth/device-token`, `/auth/device-check`, `/recordings/phone-sync/upload-url`
and `/recordings/phone-sync`. The phone holds a recordings-only token (valid 180 days,
`DEVICE_TOKEN_EXPIRES_IN` on the server). That token can't open anything else in
the dashboard. When it expires, the app shows a notification asking the HR to sign in again.
