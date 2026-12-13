#!/bin/bash
# Test helper for the build VM: runs the real DoodleOS session on a virtual screen (no monitor needed),
# the same way a login does (doodle-session), with sound services up as on real hardware.
#   vm-session.sh            (re)start the session        vm-session.sh shot FILE    take a screenshot
export XDG_RUNTIME_DIR=/run/user/$(id -u)
if [ "$1" = shot ]; then . /tmp/doodle-wl.env; export WAYLAND_DISPLAY; exec grim "$2"; fi
pkill -x labwc; for i in $(seq 60); do pgrep -x labwc >/dev/null || break; sleep 0.25; done
systemctl --user start pipewire.socket pipewire-pulse.socket wireplumber.service >/dev/null 2>&1
export WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_HEADLESS_OUTPUTS=1 WLR_LIBINPUT_NO_DEVICES=1
setsid nohup doodle-session > /tmp/labwc.log 2>&1 < /dev/null &
sleep 1
for i in $(seq 40); do W=$(ls $XDG_RUNTIME_DIR | grep -m1 "^wayland-[0-9]*$") && [ -n "$W" ] && break; sleep 0.25; done
[ -n "$DOODLE_MODE" ] && WAYLAND_DISPLAY=$W wlr-randr --output HEADLESS-1 --custom-mode $DOODLE_MODE
echo "WAYLAND_DISPLAY=$W" > /tmp/doodle-wl.env
