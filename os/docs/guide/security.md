# Security and privacy

What protects you, what DoodleOS sends over the internet, and what you can do yourself.

## What's on by default

| Protection | What it does |
|:--|:--|
| Firewall | Blocks connections to your computer that nobody asked for |
| Doodle Antivirus | Checks new files the moment they arrive |
| App Check | Stops programs whose maker can't be checked, until you allow them |
| Sandboxes | Keep App Store apps, `.doodle` apps and programs from other systems away from your files and from each other |
| Automatic security fixes | Install by themselves, after a copy of the system is saved |
| AppArmor and a hardened kernel | Limit what system services can do, even if one is broken into |
| A new network address for each Wi-Fi | Makes it harder to follow you between networks |

**Disk encryption** is your choice when you install. **Secure Boot** works on Intel and AMD PCs.

## Viruses

Doodle Antivirus uses two engines: ClamAV, with more than 3.6 million signatures, and DoodleOS's own checks, for example for a program that pretends to be a PDF. It watches
Downloads, the Desktop, Documents and the places that programs use to start by themselves. It also scans each app when it's installed.

When it finds something, the file goes to **quarantine**. It's encrypted there, so it can't run or be opened by mistake. In **Settings › Virus Protection** you decide:

* **Erase for Good** destroys it completely. This is the right choice in almost every case.
* **Open Anyway** puts the file back and opens it. Only do this if you're sure it's a mistake.

**Scan now** checks your whole home folder, and you can keep working meanwhile.

The list of known viruses downloads the first time you're online. Until then, DoodleOS's own checks protect you.

## App Check

These open straight away:

* apps from the App Store
* `.doodle` apps with a **Doodle Signature**: a server scanned them and signed them
* apps from developers that you or your school or company trust

Everything else is scanned, and then waits in **Settings › Privacy & Security** until you choose **Open Anyway**. A Doodle Signature says that nothing harmful was found.
It doesn't say that an app is good or honest.

## Encryption

Choose **Encrypt the disk** when you install. You type a password each time the computer starts, and nobody can read your files without it, even if they take the disk out.

* It can't be turned on later without installing again.
* **If you forget the password, your files are gone.** Nobody can reset it.

## What DoodleOS sends

DoodleOS has no account, no advertising and no tracking in the system. These things do use the internet:

| What | Where it goes |
|:--|:--|
| Checking for updates | DoodleOS's update server, and Debian's |
| The App Store | Flathub |
| Virus definitions | ClamAV's servers |
| Downloading an AI model, when you choose one | Hugging Face |
| The Windows translator, the first time | Debian's servers |
| "Search the web" in Spotlight | Your browser, with DuckDuckGo |
| The clock | A time server |

What you type in Spotlight, what you ask the AI, what you copy and which apps you open stay on your computer. Signatures of apps are checked offline.

Websites and apps have their own rules. The websites of DoodleOS are served by Cloudflare, which counts visits.

## Good habits

1. Get apps from the App Store when you can.
2. Keep automatic security fixes on.
3. Back up your files to another drive. Undoing an update brings the *system* back, not files you deleted.
4. Choose encryption on a laptop.
5. Be suspicious of a file that wants **Open Anyway** when you didn't expect it.

## Report a security problem

Please don't describe a serious hole in public first. Open [an issue on GitHub](https://github.com/Kvc899/DoodleOS/issues) that only says you found a security problem and where, without the details, so we can agree on a way to talk.
