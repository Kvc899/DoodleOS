# Devices and printing

Connecting Wi-Fi, headphones, screens, printers and more.

## Wi-Fi

Open **Settings › Wi-Fi**, or Control Center (`Super + C`). Press **Join** and type the password. For a hidden network, use **Other network…** at the bottom. The trash button forgets a network.

A cable works by itself: plug it in.

**No Wi-Fi hardware found?** See [Wi-Fi doesn't work](troubleshooting.md#wi-fi-doesnt-work).

## Shared folders

Open folders on a Windows PC, a Mac or a NAS in **Settings › Wi-Fi › Shared folders**. Type the other computer's IP address or name, such as `192.168.1.20`, and press **Connect**. The folder opens in Files, which asks for that computer's user name and password.

You can also do it in Files, under **Network**, but there you need the full address: `smb://192.168.1.20`. With only the number, its Connect button stays grey.

## Bluetooth

1. Put the device in pairing mode. Usually you hold its button until a light blinks.
2. Open **Settings › Bluetooth** and press **Search for devices**.
3. Press **Pair**.

Next time it's listed under **Devices**, with a **Connect** button, and its battery level if it reports one.

## Sound

**Settings › Sound** chooses the speakers and the microphone, with a volume for each. No sound? Check here that the right output is chosen. Screens and headsets count as outputs too.

## Screens

Plug the screen in. **Settings › Displays** has the resolution, the size of text and apps (100% to 200%), the rotation, and a switch for each screen when there's more than one.

**Night Light** makes the colors warmer from 7 pm to 7 am.

## Mouse, trackpad and keyboard

* **Settings › Mouse & Trackpad:** natural scrolling, tap to click and pointer speed.
* **Settings › Keyboard:** the layout, and the list of all shortcuts.

## Printers

Turn the printer on and connect it to the same Wi-Fi, or plug it in with a USB cable. Most printers appear in **Settings › Printers** by themselves within a minute. There you can choose
which one to use, print a test page and cancel what's waiting.

**It doesn't appear?** Press **Add a printer** in the same place. Very old printers may need a driver from their maker. Look for one for Linux.

**To print:** press `Super + P` (or `Ctrl + P`) in a web page, picture or document.

* DoodleOS's own windows, such as Settings, don't print. Take a screenshot, open it, and print that.
* To make a PDF, print and choose the option to print to a file.

## USB sticks and drives

Plug it in and open **Files**: it's in the list on the left. Press the eject button next to it before you pull it out. The **Disks** app can erase and format a drive.

## Graphics cards

AMD and Intel graphics work with the drivers that are included. NVIDIA cards use the open driver (nouveau): the desktop should work, but games and the AI are slower than with NVIDIA's own driver, which isn't included. The [hardware page](https://doodleos.kvchub.com/hardware) lists what's tested, what should work and what doesn't.
