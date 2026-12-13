# Updates

How DoodleOS stays up to date, and how to go back.

## Get the newest version

Open **Settings › Software Update** and press **Check now**. If there's something new, press **Update now**. The same page updates DoodleOS, Debian and the apps from the App Store. If you're asked to restart, the update finishes then.

**Security fixes and DoodleOS's own updates also install by themselves**, usually within a day. You can switch this off in **Settings › Privacy & Security**.

What changed in each version is in the [changelog](../CHANGELOG.md).

## Updating from 1.03 or older

In these versions, **Update now** stops with *Failed to obtain authentication*. The computer still updates by itself, usually within a day of being online. To do it right away, open a [terminal](terminal.md) and type this, then your password:

```sh
sudo apt update && sudo apt full-upgrade
```

Restart when it's done. From 1.05 on, the button works.

## Undo an update

Before each update, DoodleOS saves a copy of the system.

**If the computer starts:**

1. Open **Settings › Software Update**.
2. Under **Undo last update**, press **Undo…**.
3. Restart.

**If it doesn't start:**

1. Turn it on and press **Esc** a few times, or hold **Shift**.
2. Choose **Undo last update** in the menu.

Your files and settings in your home folder stay as they are. Apps and system changes since the update are undone.

## Which version do I have?

In a [terminal](terminal.md):

```sh
dpkg-query -W doodleos-desktop
```

It prints something like `1.05.202612121600`: the version, and when it was built.

## How it stays safe

Updates are signed. Your computer refuses an update that wasn't signed with DoodleOS's key, even if somebody took over the server or the network. The address is `https://doodleos-updates.kvchub.com/`.

## Do I need to download a new ISO?

No. An installed computer gets every update this way. The ISO is only for installing.
