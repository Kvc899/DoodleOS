<div align="center">

<a href="https://doodleos.kvchub.com/"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="os/docs/front/hero-dark.png">
  <img src="os/docs/front/hero-light.png" alt="DoodleOS. Your computer, but brighter. The Spotlight search and the Virus Protection page in Settings." width="100%">
</picture></a>

<br>

[![Version 1.02](https://img.shields.io/badge/version-1.02-F5E636?style=for-the-badge&labelColor=403A1B)](https://github.com/Kvc899/DoodleOS/releases)
[![Intel, AMD and ARM64](https://img.shields.io/badge/runs_on-Intel_·_AMD_·_ARM64-F5E636?style=for-the-badge&labelColor=403A1B)](#-set-it-up)
[![Built on Debian 13](https://img.shields.io/badge/built_on-Debian_13-F5E636?style=for-the-badge&labelColor=403A1B&logo=debian&logoColor=FFF8A8)](https://www.debian.org)
[![Free for personal use](https://img.shields.io/badge/free_for-personal_use-F5E636?style=for-the-badge&labelColor=403A1B)](LICENSE)

### [⬇️ Download](#%EF%B8%8F-download) &nbsp;·&nbsp; [🚀 Set it up](#-set-it-up) &nbsp;·&nbsp; [📸 See it](#-see-it) &nbsp;·&nbsp; [⌨️ Shortcuts](#%EF%B8%8F-shortcuts) &nbsp;·&nbsp; [🧩 Make an app](#-make-an-app) &nbsp;·&nbsp; [🌐 Website](https://doodleos.kvchub.com/)

</div>

**DoodleOS is a complete operating system for your PC or laptop.** It has its own desktop, settings, App Store, installer and virus protection, on top of Debian 13.
No ads, no subscription and no account. You can keep Windows next to it, and try everything from a USB stick before anything on your computer changes.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="os/docs/front/cards-dark.png">
  <img src="os/docs/front/cards-light.png" alt="Find anything. Protected from day one. An AI that stays home. Thousands of apps. Updates you can undo. Make your own apps." width="100%">
</picture>

## ⬇️ Download

| Your computer | Download | Check it |
|:--|:--|:--|
| 💻 **PC or laptop with Intel or AMD** (most computers) | [**doodleos-1.0-amd64.iso**](https://github.com/Kvc899/DoodleOS/releases/download/v1.0/doodleos-1.0-amd64.iso) · 1.7 GB | [SHA-256](https://github.com/Kvc899/DoodleOS/releases/download/v1.0/doodleos-1.0-amd64.iso.sha256) |
| 🍎 **ARM64 computer, or a virtual machine on an Apple-silicon Mac** | [**doodleos-1.0-arm64.iso**](https://github.com/Kvc899/DoodleOS/releases/download/v1.0/doodleos-1.0-arm64.iso) · 1.7 GB | [SHA-256](https://github.com/Kvc899/DoodleOS/releases/download/v1.0/doodleos-1.0-arm64.iso.sha256) |

**You need** a 64-bit computer that starts with UEFI, 4 GB of memory (8 GB for the AI) and 32 GB of disk space.
Once installed, DoodleOS updates itself to the newest version, 1.02.

> [!TIP]
> On Windows or Linux you don't need to download anything here, and you don't need a USB stick. One line does it all: see below.

## 🚀 Set it up

<img src="os/docs/front/steps-light.png" alt="1. Get it: run one line on Windows or Linux, or write a USB stick. 2. Restart. 3. Choose: keep your system next to it, or replace it. 4. Say hello: set up Wi-Fi, the look and the AI." width="100%">

> [!IMPORTANT]
> Back up your files first, as you should before any change to a disk. The installer changes nothing until you press **Install**.

<details open>
<summary><h3>🪟 From Windows (no USB stick)</h3></summary>

1. Open the **Start menu**, type `PowerShell` and choose **Run as administrator**.
2. Paste these two lines and press <kbd>Enter</kbd>:

   ```powershell
   irm https://doodleos.kvchub.com/install/from-windows.ps1 -OutFile $env:TEMP\doodleos.ps1
   powershell -ExecutionPolicy Bypass -File $env:TEMP\doodleos.ps1
   ```

3. Choose whether to **keep Windows** next to DoodleOS or replace it. The right version downloads and is checked.
4. **Restart.** The installer starts by itself.

**Needs** 6 GB of memory and about 9 GB free on C:, plus room for DoodleOS if you keep Windows.

**What it changes on Windows:** it takes 4.5 GB from C: for a small start-up partition, adds a one-time start-up entry, and pauses BitLocker for two restarts if it's on.

**Windows starts instead of the installer?** Your PC blocks other systems. In its firmware settings (often <kbd>F2</kbd> or <kbd>Del</kbd> at power-on), allow the *Microsoft third-party UEFI CA*, or turn Secure Boot off for the install.

</details>

<details>
<summary><h3>🐧 From Linux (no USB stick)</h3></summary>

1. Open a terminal and paste this:

   ```sh
   curl -fsSL https://doodleos.kvchub.com/install/from-linux.sh | sudo sh
   ```

2. **Restart** and choose **Install DoodleOS** in the start-up menu. If you don't choose it, your current system starts as usual.

**Works from** any Linux that starts with GRUB: Ubuntu, Debian, Fedora, Mint, Pop!_OS and most others. **Needs** 6 GB of memory and 4 GB of free space.

**Secure Boot:** with it on, this works from Debian and systems based on it. From Ubuntu, Fedora and others, turn it off for the install, or use a USB stick.

</details>

<details>
<summary><h3>💾 With a USB stick (try it first)</h3></summary>

1. [Download](#%EF%B8%8F-download) the version for your computer.
2. Write it to a USB stick of 8 GB or more with [balenaEtcher](https://etcher.balena.io), or with Rufus in **DD mode**. This erases the stick.
3. Start the computer from the stick. Most PCs show a start-up menu with <kbd>F12</kbd>, <kbd>F11</kbd>, <kbd>F9</kbd> or <kbd>Esc</kbd> at power-on.
4. Choose **Try or install DoodleOS** and look around for as long as you like.
5. Ready? Open **Install DoodleOS** in the Dock.

</details>

<details>
<summary><h3>🍎 On a Mac</h3></summary>

* **Apple silicon (M1 and later):** run it in a virtual machine. [UTM](https://mac.getutm.app) is free: make a new virtual machine, choose **Virtualize**, then **Linux**, and pick the **arm64** ISO. Give it 4 GB of memory or more and a 32 GB disk. Running it directly on the Mac isn't ready yet.
* **Intel Macs:** use a USB stick with the **amd64** ISO, and hold <kbd>Option</kbd> at start-up.

</details>

### In the installer

| Choice | What it does |
|:--|:--|
| 🤝 **Install alongside** | Keeps your current system. It needs about 26 GB of free space. A menu at each start asks which one you want |
| 🧹 **Erase this disk** | Replaces **everything** on that disk with DoodleOS |
| 🔐 **Encrypt** | Keeps your files private if the computer is lost. You type a password when it starts |

It takes about ten minutes. After the restart, a short setup helps you with Wi-Fi, the look and the AI.

### Your first five minutes

1. Press <kbd>Super</kbd> + <kbd>Space</kbd> and type anything: `wifi`, `12*8`, the name of an app.
2. Open the **App Store** and get your favorite apps.
3. Open **Settings › AI** if you'd like the built-in AI. It recommends a model that fits your computer.
4. Open **Settings › Appearance** to choose light, dark or automatic.

<details>
<summary><b>🛟 Something went wrong after an update?</b></summary>

<br>

DoodleOS saves a copy of the system before each update. Your own files are never touched when you go back.

* Open **Settings › Software Update › Undo last update** and restart, or
* if the computer won't start, press <kbd>Esc</kbd> a few times while it starts and choose **Undo last update**.

</details>

📖 More detail is in the [install guide](os/docs/INSTALL.md).

## 📸 See it

<table>
<tr>
<td width="50%"><img src="os/website/public/img/spotlight.png" alt="Spotlight finding Wi-Fi settings"><br><b>🔎 Spotlight</b>: one shortcut finds everything</td>
<td width="50%"><img src="os/website/public/img/launchpad.png" alt="Launchpad with every app"><br><b>🚀 Launchpad</b>: every app in one place</td>
</tr>
<tr>
<td><img src="os/website/public/img/control.png" alt="Control Center"><br><b>🎛️ Control Center</b>: Wi-Fi, sound, dark mode and more</td>
<td><img src="os/website/public/img/settings-virus.png" alt="Virus Protection in Settings"><br><b>🛡️ Doodle Antivirus</b>: on from the start</td>
</tr>
<tr>
<td><img src="os/website/public/img/settings-ai.png" alt="AI models in Settings"><br><b>✨ Built-in AI</b>: pick a model, or don't use it</td>
<td><img src="os/website/public/img/settings-dark.png" alt="Settings in dark mode"><br><b>🌙 Dark mode</b>: by hand or automatic</td>
</tr>
</table>

<sub>Real screenshots of DoodleOS 1.0.</sub>

## ⌨️ Shortcuts

<kbd>Super</kbd> is the Windows key, or <kbd>⌘</kbd> on a Mac keyboard.

| Press | To | Press | To |
|:--|:--|:--|:--|
| <kbd>Super</kbd> + <kbd>Space</kbd> | 🔎 Search everything | <kbd>Super</kbd> + <kbd>P</kbd> | 🖨️ Print what's in front |
| <kbd>Super</kbd> + <kbd>A</kbd> | 🚀 See all apps | <kbd>Super</kbd> + <kbd>V</kbd> | 📋 Open the clipboard history |
| <kbd>Super</kbd> + <kbd>C</kbd> | 🎛️ Open Control Center | <kbd>Super</kbd> + <kbd>Shift</kbd> + <kbd>S</kbd> | 📷 Screenshot an area |
| <kbd>Super</kbd> + <kbd>E</kbd> | 📁 Open Files | <kbd>Super</kbd> + <kbd>Shift</kbd> + <kbd>A</kbd> | ✨ Ask the AI about the screen |
| <kbd>Super</kbd> + <kbd>B</kbd> | 🌐 Open the web browser | <kbd>Super</kbd> + <kbd>←</kbd> / <kbd>→</kbd> | 🪟 Put a window on one half |
| <kbd>Super</kbd> + <kbd>T</kbd> | ⬛ Open a terminal | <kbd>Super</kbd> + <kbd>L</kbd> | 🔒 Lock the screen |

## 🛡️ How it keeps you safe

Before a program opens for the first time, **App Check** looks at where it came from and what's inside:

```mermaid
flowchart LR
  A["📥 You open a program"] --> B{"🦠 Is it clean?"}
  B -- no --> Q["🔐 Locked away in quarantine"]
  B -- yes --> C{"✍️ Do we know who made it?"}
  C -- yes --> S["✅ It opens in its sandbox"]
  C -- no --> W["✋ It waits for your OK"]
  W -- "Open Anyway" --> S
  classDef sun fill:#F5E636,stroke:#403A1B,color:#403A1B
  classDef paper fill:#FFF8A8,stroke:#403A1B,color:#403A1B
  classDef olive fill:#403A1B,stroke:#F5E636,color:#FFF8A8
  class A,S sun
  class B,C paper
  class Q,W olive
```

* **Two virus engines:** ClamAV's 3.6 million signatures, plus DoodleOS's own checks for disguised programs
* **Private by design:** App Check works offline and never reports what you open. The AI answers on your own computer
* **On from the start:** a firewall, AppArmor and automatic security fixes
* **Yours to check:** the code is right here. [How it all fits together](os/README.md#how-it-fits-together)

**🪟 Windows programs:** open an `.exe` and DoodleOS asks first, then runs it with Wine in the sandbox. Many work well. Some don't, especially games with anti-cheat.

## 🧩 Make an app

If you can make a web page, you can make a DoodleOS app. The SDK works on Mac, Windows and Linux, and is already on DoodleOS.

```sh
curl -fsSL https://doodleos-dev.kvchub.com/sdk/install.sh | sh        # Mac and Linux
irm https://doodleos-dev.kvchub.com/sdk/install.ps1 | iex             # Windows, in PowerShell
```

```sh
doodle-sdk new hello      # make an app
doodle-sdk run hello      # see it, live, while you edit
doodle-sdk keygen         # once: your developer key
doodle-sdk pack hello     # one .doodle file to share
```

Apps can use the on-device AI, files, printing, notifications and their own shortcuts, each with the person's permission where it matters.
**Your apps are yours, and you may sell them.** → [Developer site](https://doodleos-dev.kvchub.com/) · [SDK guide](os/docs/SDK.md)

## 🔨 Build it yourself

On a computer or virtual machine with **Debian 13**:

```sh
git clone https://github.com/Kvc899/DoodleOS.git
cd DoodleOS
sudo OUT="$HOME/doodle-out" bash os/build/build-all.sh amd64      # or arm64, or all
```

You get the ISO and its packages in `~/doodle-out`. The [developer README](os/README.md#building) explains each piece.

| Folder | What's inside |
|:--|:--|
| 🖥️ [`os/shell`](os/shell) and [`os/session`](os/session) | The desktop: bar, Dock, Spotlight, Settings, App Store |
| 🦀 [`os/rust`](os/rust) | The parts that guard the system: sandbox, administrator helper, AI runner |
| 🦠 [`os/antivirus`](os/antivirus) | The virus engines |
| 🧠 [`os/services`](os/services) | The desktop's brain, and the installer |
| 🧩 [`os/sdk`](os/sdk) | The SDK for making apps |
| 💿 [`os/build`](os/build) and [`os/packaging`](os/packaging) | Everything that builds the packages and the ISOs |
| 🌐 [`os/website`](os/website) | Both websites |

**What isn't here:** the server that gives apps a Doodle Signature, and secret keys. DoodleOS works without that server and doesn't contact it when you open an app.

## 💬 Questions

<details><summary><b>Is it really free?</b></summary><br>Yes, for personal use. There are no ads, no subscription and no account.</details>
<details><summary><b>Can I keep Windows?</b></summary><br>Yes. Choose <b>Install alongside</b>. A menu at each start lets you pick DoodleOS or Windows.</details>
<details><summary><b>Do I have to use the AI?</b></summary><br>No. Nothing is downloaded until you pick a model, and you can delete it any time.</details>
<details><summary><b>What if I change my mind during the install?</b></summary><br>Nothing on your disks is erased until you press <b>Install</b>. Before that, just restart.</details>
<details><summary><b>Will it work on my computer?</b></summary><br>Most PCs from the last ten years should work. Start it from a USB stick to find out: you can try Wi-Fi, sound and graphics before you install anything.</details>

**Found a problem, or have an idea?** [Open an issue](https://github.com/Kvc899/DoodleOS/issues). It helps to say which computer you have.

## 📄 License

The [DoodleOS Personal License](LICENSE), in short:

| | |
|:-:|:--|
| ✅ | Use it, read it, change it and share it, for free, for personal use |
| ✅ | Sell the apps you make with the SDK |
| ❌ | Anything commercial with DoodleOS itself, unless we agreed to it in writing |
| ❌ | Using the DoodleOS name, logo, icons, wallpapers or other artwork for your own version |

So this is source you can read and build, but not "open source" in the official sense. Some parts have their own license: `os/antivirus` is GPL-2.0-or-later, the fonts are under the SIL Open Font License, and the files in `os/session/protocols` say theirs inside.

<div align="center">
<br>
<a href="https://doodleos.kvchub.com/"><img src="os/website/public/img/logo.svg" width="72" alt="DoodleOS"></a>
<br><br>
<b>Ready for a brighter computer?</b><br>
<a href="#-set-it-up">Set it up</a> · <a href="https://doodleos.kvchub.com/">doodleos.kvchub.com</a>
</div>
