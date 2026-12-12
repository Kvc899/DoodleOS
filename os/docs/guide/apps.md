# Apps

Where to get apps, what DoodleOS does with programs from other places, and how to remove them.

## The App Store

The App Store has thousands of apps from [Flathub](https://flathub.org). Each one runs in a sandbox. Search or browse, press the button to get an app, and it
appears in `Super + A`. These apps open straight away.

**To remove an app,** open the App Store, choose **Installed** and press **Remove**. Its settings and files stay, in case you get it again. **Updates** come through **Settings › Software Update**.
**Settings › Storage › Remove unused app parts** clears what removed apps left behind.

## Which file for which program?

| File | What it is | What happens when you open it |
|:--|:--|:--|
| `.doodle` | An app made for DoodleOS | It shows who made it and what it may use, and then installs |
| `.flatpakref`, `.flatpak` | A Flatpak app | Asks, then installs |
| `.deb` | A package for Debian | Asks, then installs. Choose one for **Debian 13** |
| `.AppImage`, a Linux program | Runs without installing | Scanned, waits for **Open Anyway**, then runs in a sandbox |
| `.exe`, `.msi` | A Windows program | The same, and runs through Wine |
| `.app` | A Mac program | Experimental: most Mac apps with windows don't work |

If there's a choice, take the app from the App Store.

## "Can't be opened yet"

DoodleOS stops a program when it can't check who made it. This is **App Check**. If you trust where the program came from:

1. Open **Settings › Privacy & Security**.
2. Find the program under **App Check**.
3. Press **Open Anyway**.

DoodleOS remembers your answer for exactly that file, and asks again if the file changes. For a `.doodle` app, updates from the same developer open too.

## Windows programs

Open the `.exe`. The first time, DoodleOS downloads the Windows translator (Wine). It then asks what the program may use:

| Choice | At first | When to turn it on |
|:--|:--|:--|
| Your Documents folder | On | It needs to open or save your files |
| The internet | Off | It downloads something or signs in |
| Microphone and camera | Off | Calls and recording |
| The older display system (X11) | Off | Only if the program shows no window without it |

Your answers are in **Settings › Privacy & Security › Programs you allowed**. Press **Reset** there to be asked again. **Settings › Windows & Mac Apps** can get Wine in advance,
remove it, or ask every time.

**Not every program works.** Programs that need their own drivers usually don't. Look in the App Store first, because many well-known programs have a Linux version.

## Games

Get **Steam** from the App Store. It includes Proton, the best translator for Windows games.

Games with kernel anti-cheat, such as Fortnite and Valorant, can't run on Linux. Use cloud gaming in the browser for those.

## Apps made for DoodleOS

A `.doodle` file is one app in one signed file. Before it installs, you see:

* **who made it**, and whether DoodleOS can check that;
* **what it can use**, with the developer's reason for each thing;
* **what it says it collects** about you;
* **its keyboard shortcuts**, if it has any.

An app that doesn't ask for the internet can't use it at all. You can switch each permission off later in **Settings › Privacy & Security**, and each shortcut in
**Settings › Keyboard**.

Want to make one? [Learn to code](../CODING.md) starts from zero.

## Default apps

**Settings › Default Apps** decides what opens web links, email, folders, text files, pictures, videos, music and PDFs.
