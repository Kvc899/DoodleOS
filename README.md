# DoodleOS: the source code

Everything that makes [DoodleOS](https://doodleos.kvchub.com/) different from the Debian 13 it's built on: the desktop, the system
apps, the installer, App Check, the sandbox, Doodle Antivirus, the SDK, the websites and the scripts that build it all.
Read what runs on your computer, and build it yourself.

* **Start here:** [os/README.md](os/README.md) says what's where, how it fits together and how to build it
* **Antivirus:** [os/antivirus](os/antivirus) and [os/rust/avd](os/rust/avd)
* **What opens, and in which sandbox:** [os/rust/open](os/rust/open)
* **The only program that changes the system as administrator:** [os/rust/admin](os/rust/admin)
* **The AI's sandbox:** [os/rust/runner](os/rust/runner)
* **The SDK:** [os/sdk](os/sdk) · [guide](os/docs/SDK.md) · [developer site](https://doodleos-dev.kvchub.com/)
* **Downloads:** [the ISOs and their checksums](https://github.com/Kvc899/DoodleOS/releases)

**What isn't here:** the server that gives apps a Doodle Signature, and secret keys. DoodleOS works without that
server, doesn't contact it when you open an app, and scans every app itself when it's installed. What the server signs is
checked by code you can read: [os/sdk/lib/doodlepkg.py](os/sdk/lib/doodlepkg.py).

## License

The [DoodleOS Personal License](LICENSE), in short:

* **Yes:** use it, read it, change it and share it, for free, for personal use
* **No:** anything commercial, unless we agreed to it in writing
* **Not included:** the DoodleOS name, logo, icons, wallpapers and other artwork. If you share your own version, take them
  out and give it a name of its own
* **Apps you make with the SDK are yours**, and you may sell them

That means this is source you can read and build, not "open source" in the official sense, which would allow commercial use.
Some parts have their own license: `os/antivirus` is GPL-2.0-or-later because it works with ClamAV, the fonts are under the
SIL Open Font License, and the files in `os/session/protocols` say theirs inside.
