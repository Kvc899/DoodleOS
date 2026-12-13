# When something goes wrong

Find what you see, and try the steps in order.

## It doesn't start from the USB stick

1. Press the start-up menu key right after turning the computer on: often F12, F11, F9 or Esc.
2. Write the stick again. In Rufus, choose *DD mode*. Try another USB port, too.
3. Check that the download is complete: compare it with the [SHA-256](https://doodleos.kvchub.com/#download).
4. In the firmware settings (F2 or Del at power-on), allow the *Microsoft third-party UEFI CA*, or turn Secure Boot off.
5. DoodleOS needs UEFI. A very old PC that only has "Legacy" or "BIOS" mode can't start it.

## After the Windows helper, Windows just starts again

Your PC blocks other systems. Do step 4 above, then run the helper again. It reuses the download.

## The installer says there isn't enough room

Installing next to another system needs about 26 GB of **unpartitioned** space. In Windows, open *Disk Management*, right-click C: and choose *Shrink Volume*. The [Windows helper](../INSTALL.md#1-from-windows-no-usb-stick) can do this for you.

## The screen stays black

1. Wait a minute. The first start takes longer.
2. Try another cable or screen, and the computer's own graphics port if it has one.
3. After an update: turn it on, press **Esc** a few times and choose [Undo last update](updates.md#undo-an-update).
4. NVIDIA cards are the most likely to have trouble. See the [hardware page](https://doodleos.kvchub.com/hardware).

## Wi-Fi doesn't work

**Did you install from the 1.0 download?** Wi-Fi can't connect there: a program was missing. It's fixed since DoodleOS 1.03. Get online once with a network cable, or connect an Android phone by USB and turn on USB tethering. Then [update from the terminal](updates.md#updating-from-103-or-older). You can also install again from the new download.

1. Open **Settings › Wi-Fi**. Is it switched on? Some laptops also have a key or a switch for it.
2. If it says *No Wi-Fi hardware found*, get online another way: a network cable, or your phone with USB tethering.
3. Install all updates and restart.
4. Still nothing? Look up your Wi-Fi chip on the [hardware page](https://doodleos.kvchub.com/hardware). A small USB Wi-Fi adapter that works with Linux is a cheap way out.

**It joins, but there's no internet:** forget the network with the trash button and join again. On a hotel or airport network, open any website to get its sign-in page.

## No sound

Open **Settings › Sound**. Choose another output, check that *Mute* is off, and unplug the headphones. A screen with HDMI often takes over the sound.

## An app doesn't open

* **"Can't be opened yet":** that's [App Check](apps.md#cant-be-opened-yet).
* **"Wasn't opened":** the antivirus found something in it. See [Viruses](security.md#viruses).
* **Nothing happens with a Windows program:** reset it in **Settings › Privacy & Security › Programs you allowed**, open it again, and turn on *The older display system (X11)*.
* **An App Store app crashes:** update it, or remove it and get it again.

## The computer is slow

1. An AI model that's too big uses all the memory. Choose a smaller one in **Settings › AI**, or turn the AI off.
2. Look in **Settings › Storage**. A full disk makes everything slow.
3. On a laptop, choose *Balanced* or *Performance* in **Settings › Battery & Power**.

## The AI doesn't answer

| It says | Do this |
|:--|:--|
| No AI model is installed yet | Press **Choose a model** |
| AI is turned off | Switch it on in **Settings › AI** |
| The AI service is not running | Log out and in again, or restart |

## I forgot my password

* **Another administrator** can change it in **Settings › Users**.
* **The disk password** of an encrypted disk can't be recovered. You can only install again, which erases everything.

## The printer doesn't appear

Check that it's on, and on the same Wi-Fi. Then try a USB cable, and **Settings › Printers › Add a printer**.

## A file is gone

Look in **Files › Trash**, and then in **Settings › Virus Protection**, because the antivirus may have moved it to quarantine.

## Remove DoodleOS

**You installed it next to Windows:**

1. Copy your files to another drive.
2. Start Windows and open *Disk Management*.
3. Delete the partitions that belong to DoodleOS. Be careful: deleting the wrong one erases Windows. If you aren't sure, ask somebody who knows.
4. Right-click C: and choose *Extend Volume*.

**It's the only system:** install another one from a USB stick, which replaces it.

## Ask for help

[Open an issue on GitHub](https://github.com/Kvc899/DoodleOS/issues). Say:

* what you did, what you expected and what happened;
* which computer you have (**Settings › About**);
* which version (see [Updates](updates.md#which-version-do-i-have)).

Issues are public, so leave out passwords, email addresses and anything else that's private. A screenshot (`Super + Shift + S`) helps a lot.
