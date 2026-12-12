//! Where DoodleOS keeps things for the person running the program.
use std::path::PathBuf;

pub fn home() -> PathBuf {
    std::env::var_os("DOODLE_HOME")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/"))
}

/// ~/.config/doodle
pub fn conf() -> PathBuf {
    home().join(".config/doodle")
}

/// ~/.local/share/doodle
pub fn data() -> PathBuf {
    home().join(".local/share/doodle")
}

/// $XDG_RUNTIME_DIR (per login session, only this person can read it)
pub fn runtime() -> PathBuf {
    std::env::var_os("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(format!("/run/user/{}", unsafe { libc::getuid() })))
}
