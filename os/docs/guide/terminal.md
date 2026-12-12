# Terminal commands

Nothing on DoodleOS needs the terminal, but it's there: `Super + T`.

## doodlectl: control the desktop

| Command | What it does |
|:--|:--|
| `doodlectl spotlight` | Opens search. Also `launchpad`, `clipboard`, `control-center`, `menu` and `show-desktop` |
| `doodlectl screenshot area` | Takes a screenshot and prints where it was saved. `screen` takes the whole screen |
| `doodlectl ask-screen` | Select a part of the screen and ask the AI about it |
| `doodlectl ask "Why is the sky blue?"` | Asks the AI and prints the answer |
| `doodlectl open FILE` | Opens a file, with the same checks as a double-click |
| `doodlectl open-default browser` | Opens your browser. Also `files` and `terminal` |
| `doodlectl print` | Prints the window in front |
| `doodlectl volume up` | Also `down` and `mute` |
| `doodlectl brightness up` | Also `down` |
| `doodlectl mic-mute` | Microphone on or off |
| `doodlectl status` | Network, battery, sound and AI, as JSON |

## doodle-sdk: make apps

| Command | What it does |
|:--|:--|
| `doodle-sdk new FOLDER` | Makes a new app. `--template ai` starts with AI. Also `--name`, `--id` and `--developer` |
| `doodle-sdk run FOLDER` | Opens the app, and reloads when you save. `--browser` uses the preview |
| `doodle-sdk check FOLDER` | Looks for mistakes |
| `doodle-sdk keygen` | Makes your developer key, once |
| `doodle-sdk pack FOLDER` | Makes the signed `.doodle` file. `-o FILE` chooses where |
| `doodle-sdk info FILE` | Shows who signed a package and what it may use |
| `doodle-sdk notarize FILE` | Asks for a Doodle Signature |
| `doodle-sdk install FILE` | Installs an app on this computer (DoodleOS only) |
| `doodle-sdk list` | Lists installed `.doodle` apps (DoodleOS only) |
| `doodle-sdk remove ID` | Removes one (DoodleOS only) |

`doodle-sdk COMMAND --help` lists all options.

## Debian's commands

DoodleOS is Debian 13, so what you read about Debian 13 mostly works here too.

| Command | What it does |
|:--|:--|
| `sudo apt update` and `sudo apt upgrade` | Updates the system, without the copy that Settings saves first |
| `sudo apt install NAME` | Installs a Debian package |
| `flatpak list` | Lists the apps from the App Store |
| `flatpak install flathub ID` | Installs one |
| `journalctl -b -p err` | Shows errors since the last start |
| `uname -r` | Shows the Linux version |

**Careful:** `sudo` can change or break anything. Don't paste a command that you don't understand.
