# Devices and printing

Connecting your phone, beaming files across the room or across the world, sharing screens and mice, and setting up Wi-Fi, cameras, printers and scanners.

## Your phone (Doodle Phone Connect)

Open **Settings › Phone** to link your phone with your DoodleOS computer over your Wi-Fi. You can connect in three ways:

* **Android app:** Doodle Phone Connect runs quietly in the background and connects by itself whenever you're home. Replies to phone notifications, text messages and call alerts, browsing and beaming photos and files, automatic backup of new phone photos, shared clipboard (text and pictures), battery level, using your phone as a trackpad, showing your phone's screen on the computer, **Use as webcam**, and asking your computer's AI.
* **iPhone app and Shortcuts:** send and grab files and photos, control music, use your phone as a trackpad, share pages or files straight from iOS (**Share › Doodle Connect**), copy and paste across devices when you open the app, and talk to your computer's AI from the app or from Apple **Shortcuts**.
* **No app needed:** open the address shown in **Settings › Phone** in any phone's browser and add it to your home screen.

**Pick up where you left off:** the web page or document open in front of you on DoodleOS appears on your phone with **Open here** (YouTube videos carry on at the exact second), and pages or files you share from your phone wait neatly in the Dock. Private browser windows are never shared.

### Reaching your computer away from Wi-Fi (5G relay)

Want to reach your home desktop while you're out on 5G? Turn on **Reach this computer outside your Wi-Fi** in **Settings › Phone** and save the **20-character code** on your phone. Open the web page shown there in your phone's browser and enter your code to:

* send or pull clipboard text while your computer is unlocked;
* stream non-hidden files from **Desktop** or **Downloads**;
* ask questions to your home computer's own local AI hardware.

Your 20-character code derives an end-to-end encryption key directly on your phone and never travels to the server — zero bytes are stored in the cloud, and you can turn each of the three switches off individually.

## Doodle Drop and Nearby Share

DoodleOS gives you two built-in ways to send files and notes without uploading them to a cloud drive:

* **Nearby Share (**Settings › Nearby Share**):** sends files, whole folders or text straight to another DoodleOS computer on the same Wi-Fi (also available in Control Center and by right-clicking in Files). Nothing goes over the internet. Both screens show the same four digits first so you know nobody is in between, and the receiver is asked before anything is saved.
* **Doodle Drop (**Settings › Doodle Drop**, or right-click a file in **Files › Scripts › Send with Doodle Drop**):** streams files or quick notes live and end-to-end encrypted between your DoodleOS computer and **any phone, Mac, Windows PC or Linux browser anywhere**. Share the one-time code (6 digits and 8 letters), scan the QR code, or copy the `#` link (everything after `#` stays in the browser and is never sent to the server). Encrypted chunks stream straight from sender memory to receiver memory with **zero bytes stored on the server**.

## One Mouse & Keyboard, Second Screen and Sync

* **One Mouse & Keyboard (**Settings › One Mouse & Keyboard**):** put two DoodleOS computers side by side, link them once with a short code, and push your mouse pointer off the left or right edge of your screen to keep typing and clicking on the other computer — encrypted over your home network.
* **Second Screen (**Settings › Second Screen**):** turns any tablet or phone on your Wi-Fi into an extra monitor to the right of your screen, right inside its browser with nothing to install. Drag windows across just like a wired display; switch it off and any windows on it jump back to your main screen.
* **Sync (**Settings › Sync**):** makes a second DoodleOS computer match this one — settings, look, apps and files — straight over your own network without sending anything online. Newer files on the receiving computer are kept safe.
* **Remote Help (**Settings › Remote Help**):** gives a one-time code to someone you trust so they can view your screen in any web browser, and use your mouse only if you separately click to allow it.

## Wi-Fi

Open **Settings › Wi-Fi**, or Control Center (`Super + C`). Press **Join** and type the password. For a hidden network, use **Other network…** at the bottom. The trash button forgets a network.

A cable works by itself: plug it in.

**No Wi-Fi hardware found?** See [Wi-Fi doesn't work](troubleshooting.md#wi-fi-doesnt-work).

## Shared folders

Open folders on a Windows PC, a Mac or a NAS in **Settings › Wi-Fi › Shared folders**. Type the other computer's IP address or name, such as `192.168.1.20`, choose Windows/Mac/NAS (SMB), SSH (SFTP) or FTP, and press **Connect**. The folder opens in Files, which asks for that computer's user name and password.

You can also do it in Files, under **Network**, where you type the full address such as `smb://192.168.1.20`.

## Bluetooth

1. Put the device in pairing mode. Usually you hold its button until a light blinks.
2. Open **Settings › Bluetooth** and press **Search for devices**.
3. Press **Pair**.

Next time it's listed under **Devices**, with a **Connect** button, and its battery level if it reports one.

## Sound

**Settings › Sound** chooses the speakers and the microphone, with a volume and mute for each, individual **volume sliders for every open app playing sound**, and a switch for the DoodleOS **start-up sound** (which also stays silent whenever you muted the computer before shutting down). No sound? Check here that the right output is chosen — HDMI screens and headsets count as outputs too.

## Camera effects

Open **Settings › Camera** to turn on **Doodle Camera**, a virtual camera you can pick inside any video-call app or browser:

* **Background blur** blurs the room behind you on your own computer.
* **Use your phone as the webcam** picks the crisp camera from [Doodle Phone Connect](#your-phone-doodle-phone-connect) wirelessly.
* **Color looks and mirror** adjust warmth (*Warm*, *Cool*, *Vivid*, *Black & white*), resolution and mirroring.

## Screens

Plug the screen in. **Settings › Displays** has the resolution, the size of text and apps (100% to 200%), the rotation, and a switch for each screen when there's more than one.

**Night Light** makes evening colors warmer (from sunset to sunrise, at set times, or all day), and **Color tone** adjusts the screen's daytime warmth.

## Mouse, trackpad and keyboard

* **Settings › Mouse & Trackpad:** natural scrolling, tap to click, three- and four-finger trackpad gestures and pointer speed.
* **Settings › Keyboard:** the typing layout, switches for your apps' shortcuts, and the list of all DoodleOS [shortcuts](shortcuts.md).

## Printers

Turn the printer on and connect it to the same Wi-Fi, or plug it in with a USB cable. Most printers appear in **Settings › Printers** by themselves within a minute. There you can choose which one to use, print a test page and cancel what's waiting.

* **Scanners and step-by-step setup:** press **Print & Scan…** in **Settings › Printers** (or open **Print & Scan** from `Super + A`) to set up a stubborn printer step by step, or to scan paper sheets straight into a picture or a **PDF with searchable words**.
* **It doesn't appear?** Press **Add a printer** in **Settings › Printers**. Very old printers may need a Linux driver from their maker.
* **To print:** press `Super + P` (or `Ctrl + P`) in a web page, picture, `.doodle` app or document. To save a PDF instead of paper, choose *Print to File*.

## USB sticks and drives

Plug it in and open **Files**: it's in the list on the left. Press the eject button next to it before you pull it out.

* **Automatic USB backups:** **Settings › Backup** keeps versioned, optionally encrypted backups of your folders whenever you plug your backup drive in.
* **Encrypt a USB stick:** **Settings › Disk Encryption** can lock a USB stick or external drive with a password so nobody else can read it if you lose it.
* **Format or erase:** the **Disks** app formats and partitions drives.

## Graphics cards

AMD and Intel graphics work with the drivers that are included. NVIDIA cards use the open driver (nouveau): the desktop should work, but games and the AI are slower than with NVIDIA's own driver, which isn't included. Open **Settings › Check This Computer** on a running DoodleOS — or check the [hardware page](https://doodleos.kvchub.com/hardware) — to see how every part of your computer is supported.
