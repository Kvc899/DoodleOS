# Changelog

What changed in each version, with the newest first. An installed DoodleOS gets updates by itself, or from **Settings › Software Update**.

## DoodleOS 1.05

13 December 2026

* **Fixed:** updating from **Settings › Software Update**. It asks for your password once, saves a snapshot and installs everything. In 1.0 to 1.03 it always stopped with *Failed to obtain authentication*.
* **Fixed:** the page says what's wrong when it can't look for updates, such as no internet. It used to say that everything was up to date.
* **Fixed:** once an update is installed, the page stops offering it.
* **Fixed:** apps from the App Store update even when DoodleOS itself has nothing new.
* **Fixed:** **Log in automatically** in the installer.
* New downloads with all of this, for Intel, AMD and ARM64 computers.

**Do you have 1.0 to 1.03?** This update installs by itself, usually within a day of being online. To get it now, see [updating from 1.03 or older](guide/updates.md#updating-from-103-or-older).

## DoodleOS 1.04

12 December 2026

* **Fixed:** App Store downloads. `flatpak` now runs in a pseudo-terminal so install progress percentages stream live instead of staying stuck at 0%.
* **Fixed:** Flathub user remote setup now checks for errors instead of silently continuing, and the App Store shows a clear message if an install request fails instead of spinning forever.
* **Fixed:** full `flatpak` error lines are preserved when an install fails.
* **Fixed:** **Settings › Software Update** no longer fails with “Failed to obtain authentication” when installing updates.

## DoodleOS 1.03

12 December 2026

* **Fixed:** Wi-Fi. The program that joins Wi-Fi networks was missing, so no computer could connect. The downloads are new too, with Wi-Fi working from the start.
* **Fixed:** the names above the apps in the Dock aren't cut off any more.
* **New:** **Settings › Wi-Fi › Shared folders** opens a folder on another computer. Its IP address is enough.
* The list of networks fills in by itself, and DoodleOS says so clearly when a Wi-Fi password is wrong.

**Did you install from the 1.0 download?** That computer needs the internet once to get this update. Plug in a network cable, or connect an Android phone by USB and turn on USB tethering. Then [update from the terminal](guide/updates.md#updating-from-103-or-older).

## DoodleOS 1.02

12 December 2026

* **New:** apps made for DoodleOS can print, even without internet access. An app never sees which printers you have.
* **New for developers:** `doodle.print()`.
* Dark apps print in their light look, so the paper stays white.

## DoodleOS 1.01

12 December 2026

* **New:** press **Super + P** to print what's in front of you.
* **New:** **Settings › Printers**, with a test page and the list of what's waiting. Most printers appear by themselves.
* **New:** apps can have their own keyboard shortcuts, which work even when the app is closed. DoodleOS's own shortcuts are protected, and if two apps want the same one, you decide.
* DoodleOS asks for a restart after an update that needs one.

## DoodleOS 1.0

11 December 2026

The first version that everybody can download, for Intel, AMD and ARM64 computers.

* The desktop: top bar, Dock, Spotlight, Launchpad, Control Center, clipboard history, light and dark.
* The App Store, with thousands of apps from Flathub.
* Windows programs through Wine, in a sandbox.
* Doodle Antivirus, App Check, a firewall and disk encryption.
* An optional AI that runs on your own computer.
* Installing from Windows or Linux without a USB stick, next to your old system or instead of it.
* Updates that you can undo.

Two small updates to 1.0 followed within a day:

* The wallpaper looks right in dark mode.
* Doodle Signatures opened: developers can have an app scanned and signed for free.
* The antivirus says when its virus list hasn't arrived yet, and checks your files again once it has.

## The SDK

| Version | Date | What's new |
|:--|:--|:--|
| 1.0.4 | 13 December 2026 | Updated SDK runtime and security hardening |
| 1.0.3 | 12 December 2026 | The signer knows the newest DoodleOS shortcuts, so it stops you before an app asks for one of them |
| 1.0.2 | 12 December 2026 | Problems are reported on GitHub now |
| 1.0.1 | 12 December 2026 | Apps can print and have keyboard shortcuts. `check` finds shortcuts that aren't allowed |
| 1.0.0 | 12 December 2026 | The first version for Mac, Windows and Linux, with a preview in the browser |

## Websites and source code

12 December 2026

* This documentation, the changelog, the beginner's coding guide and the hardware page.
* The source code is public, and all downloads moved to GitHub.
* Building a whole ISO from the public source works. Before, it stopped near the end.
