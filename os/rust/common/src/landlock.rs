//! Landlock: the kernel's sandbox that any program can put itself (or a child it starts) into. Once a ruleset
//! is applied, the process and everything it starts can only touch the folders and TCP ports listed in it.
//! Works without root. On kernels without Landlock, `Ruleset::new` fails and callers carry on without it.
use std::ffi::CString;
use std::io;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::os::unix::ffi::OsStrExt;
use std::path::Path;

const SYS_CREATE_RULESET: libc::c_long = 444; // same number on every architecture
const SYS_ADD_RULE: libc::c_long = 445;
const SYS_RESTRICT_SELF: libc::c_long = 446;
const CREATE_RULESET_VERSION: u32 = 1;
const RULE_PATH_BENEATH: libc::c_int = 1;
const RULE_NET_PORT: libc::c_int = 2;

pub const EXECUTE: u64 = 1 << 0;
pub const WRITE_FILE: u64 = 1 << 1;
pub const READ_FILE: u64 = 1 << 2;
pub const READ_DIR: u64 = 1 << 3;
pub const REMOVE_DIR: u64 = 1 << 4;
pub const REMOVE_FILE: u64 = 1 << 5;
pub const MAKE_CHAR: u64 = 1 << 6;
pub const MAKE_DIR: u64 = 1 << 7;
pub const MAKE_REG: u64 = 1 << 8;
pub const MAKE_SOCK: u64 = 1 << 9;
pub const MAKE_FIFO: u64 = 1 << 10;
pub const MAKE_BLOCK: u64 = 1 << 11;
pub const MAKE_SYM: u64 = 1 << 12;
pub const REFER: u64 = 1 << 13; // ABI 2
pub const TRUNCATE: u64 = 1 << 14; // ABI 3
pub const IOCTL_DEV: u64 = 1 << 15; // ABI 5
const FILE_ONLY: u64 = EXECUTE | WRITE_FILE | READ_FILE | TRUNCATE | IOCTL_DEV;
pub const NET_BIND_TCP: u64 = 1 << 0; // ABI 4
pub const NET_CONNECT_TCP: u64 = 1 << 1;

/// Read files, list folders, run programs.
pub const READ_RUN: u64 = EXECUTE | READ_FILE | READ_DIR;
/// Read files and list folders.
pub const READ: u64 = READ_FILE | READ_DIR;
/// Everything inside the folder.
pub const ALL: u64 = (1 << 16) - 1;

#[repr(C)]
struct RulesetAttr {
    fs: u64,
    net: u64,
}

#[repr(C, packed)]
struct PathBeneath {
    allowed: u64,
    parent_fd: i32,
}

#[repr(C)]
struct NetPort {
    allowed: u64,
    port: u64,
}

pub struct Ruleset {
    fd: OwnedFd,
    pub abi: i32,
    fs: u64,
    net: u64,
}

/// The Landlock version this kernel speaks (0 = none).
pub fn abi() -> i32 {
    let r = unsafe { libc::syscall(SYS_CREATE_RULESET, std::ptr::null::<RulesetAttr>(), 0usize, CREATE_RULESET_VERSION) };
    if r < 0 { 0 } else { r as i32 }
}

impl Ruleset {
    /// A ruleset that limits all file access this kernel can limit, and TCP too when `net` is set (ABI 4+).
    pub fn new(net: bool) -> io::Result<Ruleset> {
        let abi = abi();
        if abi < 1 {
            return Err(io::Error::new(io::ErrorKind::Unsupported, "Landlock isn't available"));
        }
        let fs = match abi {
            1 => (1 << 13) - 1,
            2 => (1 << 14) - 1,
            3 | 4 => (1 << 15) - 1,
            _ => (1 << 16) - 1,
        };
        let net = if net && abi >= 4 { NET_BIND_TCP | NET_CONNECT_TCP } else { 0 };
        let attr = RulesetAttr { fs, net };
        let size = if abi >= 4 { std::mem::size_of::<RulesetAttr>() } else { 8 };
        let fd = unsafe { libc::syscall(SYS_CREATE_RULESET, &attr as *const RulesetAttr, size, 0u32) };
        if fd < 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Ruleset { fd: unsafe { OwnedFd::from_raw_fd(fd as RawFd) }, abi, fs, net })
    }

    /// Allow `access` under `path`. A path that doesn't exist is skipped.
    pub fn allow(&mut self, path: &Path, access: u64) -> io::Result<()> {
        let c = CString::new(path.as_os_str().as_bytes()).map_err(|_| io::Error::from(io::ErrorKind::InvalidInput))?;
        let pfd = unsafe { libc::open(c.as_ptr(), libc::O_PATH | libc::O_CLOEXEC) };
        if pfd < 0 {
            return Ok(());
        }
        let pfd = unsafe { OwnedFd::from_raw_fd(pfd) };
        let is_dir = std::fs::metadata(path).map(|m| m.is_dir()).unwrap_or(false);
        let mut allowed = access & self.fs;
        if !is_dir {
            allowed &= FILE_ONLY;
        }
        let rule = PathBeneath { allowed, parent_fd: pfd.as_raw_fd() };
        let r = unsafe { libc::syscall(SYS_ADD_RULE, self.fd.as_raw_fd(), RULE_PATH_BENEATH, &rule as *const PathBeneath, 0u32) };
        if r < 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
    }

    /// Allow binding (listening on) and/or connecting to a TCP port (ABI 4+; ignored before).
    pub fn allow_port(&mut self, port: u16, access: u64) -> io::Result<()> {
        if self.net == 0 {
            return Ok(());
        }
        let rule = NetPort { allowed: access & self.net, port: port as u64 };
        let r = unsafe { libc::syscall(SYS_ADD_RULE, self.fd.as_raw_fd(), RULE_NET_PORT, &rule as *const NetPort, 0u32) };
        if r < 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
    }

    pub fn raw_fd(&self) -> RawFd {
        self.fd.as_raw_fd()
    }

    /// Put this process (and all it starts from now on) under the ruleset.
    pub fn apply(self) -> io::Result<()> {
        if unsafe { restrict_self(self.raw_fd()) } != 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

/// For a child between fork and exec (Command::pre_exec): only system calls, no memory allocation.
///
/// # Safety
/// `fd` must be a Landlock ruleset file descriptor.
pub unsafe fn restrict_self(fd: RawFd) -> libc::c_long {
    if libc::prctl(libc::PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0 {
        return -1;
    }
    libc::syscall(SYS_RESTRICT_SELF, fd, 0u32)
}
