#!/usr/bin/env bash
# Copies the os/ sources into the Lima build VM at ~/doodle/os (the VM has no shared folders).
set -euo pipefail
VM=${VM:-doodle-build}
cd "$(dirname "$0")/../.."
T=$(mktemp -t doodle-src).tgz
COPYFILE_DISABLE=1 tar --no-mac-metadata --no-xattrs --no-fflags --exclude out --exclude __pycache__ --exclude '*.iso' --exclude '*.backup' --exclude .wrangler -czf "$T" os
limactl copy "$T" "$VM:/tmp/os.tgz"
limactl shell "$VM" -- bash -c 'sudo rm -rf --one-file-system ~/doodle/os && mkdir -p ~/doodle && tar -xzf /tmp/os.tgz -C ~/doodle'
rm -f "$T"
