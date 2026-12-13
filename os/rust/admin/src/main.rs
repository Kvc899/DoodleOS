//! doodle-admin: the root helper for Settings, and the only DoodleOS program that runs as root.
//! It runs through pkexec (polkit asks for an administrator's password, remembered briefly). Only these fixed,
//! validated actions exist; there is no way to run arbitrary commands through it.
//!
//!   set-locale LANG                     user-add NAME FULLNAME admin|standard   (password on stdin)
//!   user-delete NAME keep-files|delete-files                user-password NAME  (password on stdin)
//!   user-admin NAME on|off              user-fullname NAME FULLNAME
//!   snapshot LABEL                      rollback SNAPSHOT   (undo an update: the system goes back, your files stay)
//!   update       (installs every system update; a snapshot comes first)
//!   clean-system                        install-wine | remove-wine
//!   door sync|close                      boot-windows
//!   firewall on|off                     auto-updates on|off      av-update
use std::ffi::{CStr, CString};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

const GROUPS: &[&str] = &["netdev", "plugdev", "video", "audio", "render", "input", "bluetooth", "lpadmin", "scanner"];
const SNAPS: &str = "/.snapshots";
const TOP: &str = "/run/doodle-top";
const AUTO_UPDATES: &str = "/etc/apt/apt.conf.d/20doodleos-auto-upgrades";

fn die(msg: &str) -> ! {
    eprintln!("{msg}");
    std::process::exit(1);
}

fn command(prog: &str) -> Command {
    let mut c = Command::new(prog);
    c.env_clear()
        .env("PATH", "/usr/sbin:/usr/bin:/sbin:/bin")
        .env("LC_ALL", "C.UTF-8")
        .env("DEBIAN_FRONTEND", "noninteractive");
    c
}

/// Runs a program; stops with its own message if it fails. Returns what it printed.
fn run(prog: &str, args: &[&str]) -> String {
    run_input(prog, args, None)
}

fn run_input(prog: &str, args: &[&str], input: Option<&str>) -> String {
    let mut c = command(prog);
    c.args(args).stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() });
    let mut child = c.spawn().unwrap_or_else(|e| die(&format!("{prog}: {e}")));
    if let Some(i) = input {
        if let Some(mut s) = child.stdin.take() {
            let _ = s.write_all(i.as_bytes());
        }
    }
    let out = child.wait_with_output().unwrap_or_else(|e| die(&format!("{prog}: {e}")));
    if !out.status.success() {
        let err = String::from_utf8_lossy(if out.stderr.is_empty() { &out.stdout } else { &out.stderr }).trim().to_string();
        let tail: String = err.chars().rev().take(300).collect::<Vec<_>>().into_iter().rev().collect();
        die(&format!("{prog}: {tail}"));
    }
    String::from_utf8_lossy(&out.stdout).into_owned()
}

/// Runs a program and only says whether it worked.
fn quiet(prog: &str, args: &[&str]) -> bool {
    command(prog).args(args).stdout(Stdio::null()).stderr(Stdio::null()).stdin(Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
}

// ---------------------------------------------------------------- checks
fn valid_name(n: &str) -> bool {
    let b = n.as_bytes();
    !b.is_empty() && b.len() <= 32 && (b[0].is_ascii_lowercase() || b[0] == b'_')
        && b.iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'_' || *c == b'-')
}

fn valid_locale(l: &str) -> bool {
    let Some(base) = l.strip_suffix(".UTF-8") else { return false };
    let (base, modifier) = match base.split_once('@') {
        Some((b, m)) => (b, Some(m)),
        None => (base, None),
    };
    if let Some(m) = modifier {
        if m.is_empty() || !m.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return false;
        }
    }
    let (lang, country) = match base.split_once('_') {
        Some((a, b)) => (a, Some(b)),
        None => (base, None),
    };
    (2..=3).contains(&lang.len()) && lang.chars().all(|c| c.is_ascii_lowercase())
        && country.map(|c| c.len() == 2 && c.chars().all(|x| x.is_ascii_uppercase())).unwrap_or(true)
}

fn valid_label(l: &str) -> bool {
    (1..=40).contains(&l.len()) && l.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn valid_snapshot(n: &str) -> bool {
    (1..=64).contains(&n.len()) && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// 2026-12-10_103000-label: the snapshots this program makes (and may clean up)
fn is_auto_snapshot(n: &str) -> bool {
    let b = n.as_bytes();
    b.len() > 18
        && b[..4].iter().all(u8::is_ascii_digit) && b[4] == b'-' && b[5..7].iter().all(u8::is_ascii_digit) && b[7] == b'-'
        && b[8..10].iter().all(u8::is_ascii_digit) && b[10] == b'_' && b[11..17].iter().all(u8::is_ascii_digit) && b[17] == b'-'
        && b[18..].iter().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

fn full_ok(full: &str) -> &str {
    if full.is_empty() || full.chars().count() > 80 || full.contains([':', ',', '\n', '\r']) {
        die("bad full name");
    }
    full
}

struct User {
    name: String,
    uid: u32,
}

fn getpw(name: &str) -> Option<User> {
    let c = CString::new(name).ok()?;
    let p = unsafe { libc::getpwnam(c.as_ptr()) };
    if p.is_null() {
        return None;
    }
    let p = unsafe { &*p };
    Some(User { name: unsafe { CStr::from_ptr(p.pw_name) }.to_string_lossy().into_owned(), uid: p.pw_uid })
}

fn person(name: &str) -> User {
    if !valid_name(name) {
        die("bad username");
    }
    let u = getpw(name).unwrap_or_else(|| die("no such user"));
    if u.uid < 1000 || u.uid >= 60000 {
        die("not a person's account");
    }
    u
}

fn group_members(g: &str) -> Option<Vec<String>> {
    let c = CString::new(g).ok()?;
    let gr = unsafe { libc::getgrnam(c.as_ptr()) };
    if gr.is_null() {
        return None;
    }
    let mut out = Vec::new();
    let mut m = unsafe { (*gr).gr_mem };
    while !m.is_null() && !unsafe { *m }.is_null() {
        out.push(unsafe { CStr::from_ptr(*m) }.to_string_lossy().into_owned());
        m = unsafe { m.add(1) };
    }
    Some(out)
}

fn admins() -> Vec<String> {
    group_members("sudo").unwrap_or_default().into_iter().filter(|m| getpw(m).map(|u| u.uid >= 1000).unwrap_or(false)).collect()
}

fn password() -> String {
    let mut pw = String::new();
    let _ = std::io::stdin().lock().read_line(&mut pw);
    let pw = pw.trim_end_matches('\n').to_string();
    if pw.chars().count() < 4 {
        die("Choose a password with at least 4 characters.");
    }
    if pw.contains(['\n', '\r', '\0']) {
        die("bad password");
    }
    pw
}

fn arg(a: &[String], i: usize) -> &str {
    a.get(i).map(String::as_str).unwrap_or_else(|| die("missing argument"))
}

// ---------------------------------------------------------------- snapshots (undo an update)
fn on_btrfs_layout() -> bool {
    run("findmnt", &["-no", "FSTYPE", "/"]).trim() == "btrfs" && run("findmnt", &["-no", "FSROOT", "/"]).trim() == "/@" && quiet("mountpoint", &["-q", SNAPS])
}

fn timestamp() -> String {
    let mut t: libc::time_t = unsafe { libc::time(std::ptr::null_mut()) };
    let mut tm: libc::tm = unsafe { std::mem::zeroed() };
    unsafe { libc::localtime_r(&mut t, &mut tm) };
    format!("{:04}-{:02}-{:02}_{:02}{:02}{:02}", tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, tm.tm_sec)
}

/// Read-only btrfs snapshot of / in /.snapshots; keeps the 6 newest automatic ones.
/// A separate /boot (encrypted systems) isn't in the snapshot, so its kernels are saved next to it.
fn snapshot(label: &str) {
    if !valid_label(label) {
        die("bad label");
    }
    if !on_btrfs_layout() {
        println!("skipped: not on btrfs");
        return;
    }
    let name = format!("{}-{label}", timestamp());
    let dest = format!("{SNAPS}/{name}");
    run("btrfs", &["subvolume", "snapshot", "-r", "/", &dest]);
    if quiet("mountpoint", &["-q", "/boot"]) {
        run("tar", &["--one-file-system", "--exclude=./efi", "--exclude=./lost+found", "-C", "/boot", "-cf", &format!("{dest}.boot.tar"), "."]);
    }
    let mut auto: Vec<String> = std::fs::read_dir(SNAPS)
        .map(|d| d.flatten().filter(|e| e.path().is_dir()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| is_auto_snapshot(n)).collect())
        .unwrap_or_default();
    auto.sort();
    if auto.len() > 6 {
        for old in &auto[..auto.len() - 6] {
            quiet("btrfs", &["subvolume", "delete", &format!("{SNAPS}/{old}")]);
            let _ = std::fs::remove_file(format!("{SNAPS}/{old}.boot.tar"));
        }
    }
    if Path::new("/usr/sbin/update-grub").exists() {
        quiet("update-grub", &[]); // refreshes "Undo last update" in the start-up menu
    }
}

/// Installs every system update, with a snapshot first so it can be undone. Settings asked for the password once, for
/// this; a running automatic update is waited for. Nothing already installed is removed, and changed settings files stay.
fn update() {
    snapshot("before-update");
    quiet("dpkg", &["--force-confdef", "--force-confold", "--configure", "-a"]); // finish what a power cut interrupted
    let out = run(
        "apt-get",
        &["-y", "-q", "-o", "DPkg::Lock::Timeout=900", "-o", "Dpkg::Options::=--force-confdef", "-o", "Dpkg::Options::=--force-confold", "--with-new-pkgs", "upgrade"],
    );
    println!("{}", out.lines().filter(|l| l.contains(" upgraded, ")).last().unwrap_or("done"));
}

/// Put a writable copy of a snapshot in place of the system. Takes effect at the next start; the system
/// being replaced is kept as @.undone until the next undo or clean-up. The same steps run from the start-up
/// menu (initramfs: scripts/local-premount/doodle-rollback).
fn rollback(name: &str) {
    if !valid_snapshot(name) {
        die("bad snapshot name");
    }
    if !on_btrfs_layout() {
        die("Undo needs the layout the installer sets up (btrfs with snapshots).");
    }
    if !Path::new(SNAPS).join(name).is_dir() {
        die("That snapshot is gone.");
    }
    let dev = run("findmnt", &["-nvo", "SOURCE", "/"]).trim().to_string();
    let _ = std::fs::create_dir_all(TOP);
    run("mount", &["-t", "btrfs", "-o", "subvolid=5", &dev, TOP]);
    let result = std::panic::catch_unwind(|| {
        for leftover in ["@.new", "@.undone"] {
            let p = format!("{TOP}/{leftover}");
            if Path::new(&p).exists() {
                run("btrfs", &["subvolume", "delete", "-R", &p]);
            }
        }
        run("btrfs", &["subvolume", "snapshot", &format!("{TOP}/@snapshots/{name}"), &format!("{TOP}/@.new")]);
        std::fs::rename(format!("{TOP}/@"), format!("{TOP}/@.undone")).unwrap_or_else(|e| die(&e.to_string()));
        std::fs::rename(format!("{TOP}/@.new"), format!("{TOP}/@")).unwrap_or_else(|e| die(&e.to_string()));
    });
    quiet("umount", &[TOP]);
    if result.is_err() {
        die("Undo didn't finish.");
    }
    let tar = format!("{SNAPS}/{name}.boot.tar");
    if quiet("mountpoint", &["-q", "/boot"]) && Path::new(&tar).exists() {
        for e in std::fs::read_dir("/boot").into_iter().flatten().flatten() {
            let n = e.file_name();
            if n == "efi" || n == "lost+found" {
                continue;
            }
            let p = e.path();
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            let _ = if is_dir { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
        }
        run("tar", &["-C", "/boot", "-xf", &tar]);
    }
}

fn clean_rollbacks() {
    if !on_btrfs_layout() {
        return;
    }
    let dev = run("findmnt", &["-nvo", "SOURCE", "/"]).trim().to_string();
    let _ = std::fs::create_dir_all(TOP);
    if !quiet("mount", &["-t", "btrfs", "-o", "subvolid=5", &dev, TOP]) {
        return;
    }
    for leftover in ["@.new", "@.undone"] {
        let p = format!("{TOP}/{leftover}");
        if Path::new(&p).exists() {
            quiet("btrfs", &["subvolume", "delete", "-R", &p]);
        }
    }
    quiet("umount", &[TOP]);
}

fn set_locale(loc: &str) {
    if !valid_locale(loc) {
        die("bad locale");
    }
    let gen = PathBuf::from("/etc/locale.gen");
    let txt = std::fs::read_to_string(&gen).unwrap_or_default();
    let want = format!("{loc} UTF-8");
    if !txt.lines().any(|l| l == want) {
        let mut found = false;
        let mut out: Vec<String> = txt
            .lines()
            .map(|l| {
                let un = l.trim_start_matches('#').trim_start();
                if !found && l.starts_with('#') && un == want {
                    found = true;
                    want.clone()
                } else {
                    l.to_string()
                }
            })
            .collect();
        if !found {
            out.push(want);
        }
        std::fs::write(&gen, out.join("\n") + "\n").unwrap_or_else(|e| die(&e.to_string()));
        run("locale-gen", &[]);
    }
    run("localectl", &["set-locale", &format!("LANG={loc}")]);
}

fn auto_updates(on: bool) {
    let v = if on { 1 } else { 0 };
    let text = format!(
        "// Written by Settings › Privacy & Security (doodle-admin auto-updates on|off).\n\
         // Security fixes install by themselves, with a snapshot first so they can be undone.\n\
         APT::Periodic::Update-Package-Lists \"{v}\";\nAPT::Periodic::Unattended-Upgrade \"{v}\";\nAPT::Periodic::AutocleanInterval \"7\";\n"
    );
    std::fs::write(AUTO_UPDATES, text).unwrap_or_else(|e| die(&e.to_string()));
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if unsafe { libc::geteuid() } != 0 {
        die("must run through pkexec");
    }
    let caller: i64 = std::env::var("PKEXEC_UID").ok().and_then(|v| v.parse().ok()).unwrap_or(-1);
    let cmd = a.first().map(String::as_str).unwrap_or_else(|| die("usage: doodle-admin ACTION …"));
    match cmd {
        "set-locale" => set_locale(arg(&a, 1)),
        "user-add" => {
            let (name, full, kind) = (arg(&a, 1), full_ok(arg(&a, 2)), arg(&a, 3));
            if !valid_name(name) || name == "root" || name == "user" {
                die("Usernames use lowercase letters and numbers, and start with a letter.");
            }
            if getpw(name).is_some() {
                die("That username is taken.");
            }
            let mut groups: Vec<&str> = GROUPS.to_vec();
            if kind == "admin" {
                groups.push("sudo");
            }
            let groups: Vec<&str> = groups.into_iter().filter(|g| group_members(g).is_some()).collect();
            let pw = password();
            run("useradd", &["-m", "-s", "/bin/bash", "-c", full, "-G", &groups.join(","), name]);
            run_input("chpasswd", &[], Some(&format!("{name}:{pw}\n")));
        }
        "user-delete" => {
            let u = person(arg(&a, 1));
            if u.uid as i64 == caller {
                die("You can't remove your own account while using it.");
            }
            let ad = admins();
            if ad.contains(&u.name) && ad.len() == 1 {
                die("This is the only administrator.");
            }
            quiet("loginctl", &["terminate-user", &u.name]);
            if arg(&a, 2) == "delete-files" {
                run("userdel", &["-r", &u.name]);
            } else {
                run("userdel", &[&u.name]);
            }
        }
        "user-password" => {
            let u = person(arg(&a, 1));
            let pw = password();
            run_input("chpasswd", &[], Some(&format!("{}:{pw}\n", u.name)));
        }
        "user-admin" => {
            let u = person(arg(&a, 1));
            if arg(&a, 2) == "on" {
                run("gpasswd", &["-a", &u.name, "sudo"]);
            } else {
                if admins() == vec![u.name.clone()] {
                    die("There has to be at least one administrator.");
                }
                run("gpasswd", &["-d", &u.name, "sudo"]);
            }
        }
        "user-fullname" => {
            let u = person(arg(&a, 1));
            run("usermod", &["-c", full_ok(arg(&a, 2)), &u.name]);
        }
        "snapshot" => snapshot(a.get(1).map(String::as_str).unwrap_or("manual")),
        "rollback" => rollback(arg(&a, 1)),
        "update" => update(),
        "clean-system" => {
            clean_rollbacks();
            run("apt-get", &["autoremove", "--purge", "-y"]);
            run("apt-get", &["clean"]);
            quiet("flatpak", &["uninstall", "--system", "--unused", "-y", "--noninteractive"]);
            quiet("journalctl", &["--vacuum-size=100M"]);
        }
        "install-wine" => {
            let mut pkgs = vec!["wine", "wine64", "fonts-wine", "winbind"];
            if std::env::consts::ARCH == "x86_64" {
                if !run("dpkg", &["--print-foreign-architectures"]).contains("i386") {
                    run("dpkg", &["--add-architecture", "i386"]);
                }
                pkgs.push("wine32:i386"); // many Windows programs are still 32-bit
            }
            run("apt-get", &["update", "-q"]);
            let mut args = vec!["install", "-y", "-q", "--no-install-recommends"];
            args.extend(pkgs);
            run("apt-get", &args);
        }
        "remove-wine" => {
            quiet("apt-get", &["purge", "-y", "-q", "wine", "wine64", "wine32:i386", "libwine", "libwine:i386", "fonts-wine"]);
            run("apt-get", &["autoremove", "--purge", "-y", "-q"]);
        }
        // Developer mode. Only packages that weren't there before are written down, so "off" never removes somebody's own.
        "dev-tools" => {
            const LIST: &str = "/var/lib/doodle/dev-tools";
            match arg(&a, 1) {
                "on" => {
                    let want = ["git", "python3-venv", "python3-pip", "nodejs", "npm", "build-essential"];
                    let new: Vec<&str> = want.iter().copied().filter(|p| !quiet("dpkg", &["-s", p])).collect();
                    if new.is_empty() {
                        return;
                    }
                    run("apt-get", &["update", "-q"]);
                    let mut args = vec!["install", "-y", "-q", "--no-install-recommends"];
                    args.extend(&new);
                    let _ = std::fs::create_dir_all("/var/lib/doodle");
                    let before = std::fs::read_to_string(LIST).unwrap_or_default();
                    run("apt-get", &args);
                    let mut all: Vec<&str> = before.split_whitespace().chain(new.iter().copied()).collect();
                    all.sort_unstable();
                    all.dedup();
                    if std::fs::write(LIST, all.join("\n") + "\n").is_err() {
                        die("The list of tools couldn't be saved.");
                    }
                }
                "off" => {
                    let l = std::fs::read_to_string(LIST).unwrap_or_default();
                    let p: Vec<&str> = l.split_whitespace().filter(|p| p.chars().all(|c| c.is_ascii_alphanumeric() || "+-.".contains(c))).collect();
                    if !p.is_empty() {
                        let mut args = vec!["remove", "-y", "-q"];
                        args.extend(&p);
                        run("apt-get", &args);
                        run("apt-get", &["autoremove", "-y", "-q"]);
                    }
                    let _ = std::fs::remove_file(LIST);
                }
                _ => die("dev-tools on|off"),
            }
        }
        "firewall" => match arg(&a, 1) {
            "on" => {
                run("systemctl", &["enable", "--now", "doodle-firewall.service"]);
            }
            "off" => {
                run("systemctl", &["disable", "--now", "doodle-firewall.service"]);
            }
            _ => die("firewall on|off"),
        },
        "boot-windows" => {
            // The next start, and only that one, goes to the Windows that's on this computer.
            let out = Command::new("efibootmgr").output().unwrap_or_else(|_| die("efibootmgr is missing"));
            let text = String::from_utf8_lossy(&out.stdout).into_owned();
            let entry = text.lines().find_map(|l| {
                let (id, name) = l.strip_prefix("Boot")?.split_at_checked(4)?;
                let name = name.trim_start_matches('*').trim_start();
                (id.chars().all(|c| c.is_ascii_hexdigit()) && name.starts_with("Windows Boot Manager")).then(|| id.to_string())
            });
            match entry {
                Some(id) => {
                    run("efibootmgr", &["-q", "-n", &id]);
                }
                None => die("There's no Windows on this computer."),
            }
        }
        "door" => {
            // Settings › Sync: lets the other computer in through the firewall, for an hour at most.
            let door = |what: &str, extra: &str| {
                let e = format!("{{ tcp . 17171{extra}, udp . 17171{extra} }}");
                let _ = Command::new("/usr/sbin/nft").args([what, "element", "inet", "doodle_firewall", "doors", &e]).stderr(Stdio::null()).status();
            };
            match arg(&a, 1) {
                "sync" => {
                    door("delete", "");
                    door("add", " timeout 1h");
                }
                "close" => door("delete", ""),
                _ => die("door sync|close"),
            }
        }
        "auto-updates" => match arg(&a, 1) {
            "on" => auto_updates(true),
            "off" => auto_updates(false),
            _ => die("auto-updates on|off"),
        },
        "charge-limit" => {
            // Some laptops can stop charging at 80%: the kernel has a file per battery for it. Kept for the next start too.
            let v = match arg(&a, 1) {
                "80" => "80",
                "100" => "100",
                _ => die("charge-limit 80|100"),
            };
            let mut found = false;
            for e in std::fs::read_dir("/sys/class/power_supply").into_iter().flatten().flatten() {
                let f = e.path().join("charge_control_end_threshold");
                if e.file_name().to_string_lossy().starts_with("BAT") && f.exists() {
                    if let Err(err) = std::fs::write(&f, v) {
                        die(&format!("The battery didn't take it: {err}"));
                    }
                    found = true;
                }
            }
            if !found {
                die("This battery can't do that.");
            }
            let _ = std::fs::create_dir_all("/etc/tmpfiles.d");
            let keep = "/etc/tmpfiles.d/doodleos-charge.conf";
            let _ = if v == "80" {
                std::fs::write(keep, "# Settings > Battery & Power > Stop charging at 80%\nw- /sys/class/power_supply/BAT*/charge_control_end_threshold - - - - 80\n")
            } else {
                std::fs::remove_file(keep)
            };
        }
        "av-update" => {
            // freshclam checks every few hours by itself; this asks it to check now.
            run("systemctl", &["restart", "clamav-freshclam.service"]);
        }
        other => die(&format!("unknown action {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks() {
        assert!(valid_name("anna"));
        assert!(valid_name("_x-1"));
        assert!(!valid_name("Anna"));
        assert!(!valid_name("1anna"));
        assert!(!valid_name("a b"));
        assert!(!valid_name(&"a".repeat(33)));
        assert!(valid_locale("en_US.UTF-8"));
        assert!(valid_locale("de_DE@euro.UTF-8"));
        assert!(valid_locale("eo.UTF-8"));
        assert!(!valid_locale("en_US"));
        assert!(!valid_locale("en_US.UTF-8; rm -rf /"));
        assert!(valid_label("before-update"));
        assert!(!valid_label("../x"));
        assert!(valid_snapshot("2026-12-10_103000-before-update"));
        assert!(!valid_snapshot("../../etc"));
        assert!(is_auto_snapshot("2026-12-10_103000-before-update"));
        assert!(!is_auto_snapshot("my-backup"));
    }
}
