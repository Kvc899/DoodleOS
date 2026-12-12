//! Encrypted storage for files that must never run (Doodle Antivirus's quarantine) and erasing them for good.
//!
//! Each file is encrypted with its own random key (ChaCha20, RFC 8439). That does two things: a quarantined file
//! is inert (nothing can open, index or run it by accident), and erasing it can be made complete even on SSDs,
//! whose wear-levelling keeps old copies of overwritten blocks where no program can reach them: once the 44-byte
//! key is overwritten, any copy of the encrypted data that survives anywhere is noise. (Apple erases iPhones the
//! same way.) Erasing also overwrites the data itself with random bytes and flushes it to the disk first.
use std::fs::{File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;

pub fn random(buf: &mut [u8]) -> io::Result<()> {
    let mut done = 0;
    while done < buf.len() {
        let n = unsafe { libc::getrandom(buf[done..].as_mut_ptr() as *mut libc::c_void, buf.len() - done, 0) };
        if n < 0 {
            let e = io::Error::last_os_error();
            if e.kind() == io::ErrorKind::Interrupted {
                continue;
            }
            return Err(e);
        }
        done += n as usize;
    }
    Ok(())
}

fn quarter(s: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize) {
    s[a] = s[a].wrapping_add(s[b]);
    s[d] = (s[d] ^ s[a]).rotate_left(16);
    s[c] = s[c].wrapping_add(s[d]);
    s[b] = (s[b] ^ s[c]).rotate_left(12);
    s[a] = s[a].wrapping_add(s[b]);
    s[d] = (s[d] ^ s[a]).rotate_left(8);
    s[c] = s[c].wrapping_add(s[d]);
    s[b] = (s[b] ^ s[c]).rotate_left(7);
}

/// ChaCha20 keystream XOR (RFC 8439), from block `counter` on.
pub struct ChaCha20 {
    state: [u32; 16],
    block: [u8; 64],
    used: usize,
}

impl ChaCha20 {
    pub fn new(key: &[u8; 32], nonce: &[u8; 12], counter: u32) -> ChaCha20 {
        let mut s = [0u32; 16];
        s[..4].copy_from_slice(&[0x6170_7865, 0x3320_646e, 0x7962_2d32, 0x6b20_6574]);
        for i in 0..8 {
            s[4 + i] = u32::from_le_bytes(key[i * 4..i * 4 + 4].try_into().unwrap());
        }
        s[12] = counter;
        for i in 0..3 {
            s[13 + i] = u32::from_le_bytes(nonce[i * 4..i * 4 + 4].try_into().unwrap());
        }
        ChaCha20 { state: s, block: [0; 64], used: 64 }
    }

    fn refill(&mut self) {
        let mut w = self.state;
        for _ in 0..10 {
            quarter(&mut w, 0, 4, 8, 12);
            quarter(&mut w, 1, 5, 9, 13);
            quarter(&mut w, 2, 6, 10, 14);
            quarter(&mut w, 3, 7, 11, 15);
            quarter(&mut w, 0, 5, 10, 15);
            quarter(&mut w, 1, 6, 11, 12);
            quarter(&mut w, 2, 7, 8, 13);
            quarter(&mut w, 3, 4, 9, 14);
        }
        for i in 0..16 {
            self.block[i * 4..i * 4 + 4].copy_from_slice(&w[i].wrapping_add(self.state[i]).to_le_bytes());
        }
        self.state[12] = self.state[12].wrapping_add(1);
        self.used = 0;
    }

    pub fn apply(&mut self, data: &mut [u8]) {
        for b in data {
            if self.used == 64 {
                self.refill();
            }
            *b ^= self.block[self.used];
            self.used += 1;
        }
    }
}

fn private_file(p: &Path) -> io::Result<File> {
    OpenOptions::new().write(true).create_new(true).mode(0o600).open(p)
}

/// Encrypts `src` into `dir/data` with a new key kept in `dir/key`. Returns (size, sha256 of the original).
pub fn seal(src: &Path, dir: &Path) -> io::Result<(u64, String)> {
    use sha2::{Digest, Sha256};
    let mut key = [0u8; 44];
    random(&mut key)?;
    let mut kf = private_file(&dir.join("key"))?;
    kf.write_all(&key)?;
    kf.sync_all()?;
    let mut c = ChaCha20::new(key[..32].try_into().unwrap(), key[32..].try_into().unwrap(), 1);
    let mut input = File::open(src)?;
    let mut out = private_file(&dir.join("data"))?;
    let mut hash = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    let mut size = 0u64;
    loop {
        let n = input.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
        c.apply(&mut buf[..n]);
        out.write_all(&buf[..n])?;
        size += n as u64;
    }
    out.sync_all()?;
    key.iter_mut().for_each(|b| *b = 0);
    Ok((size, hash.finalize().iter().map(|b| format!("{b:02x}")).collect()))
}

/// Decrypts `dir/data` into a new file `dest` (which must not exist). Returns the sha256 of what was written.
pub fn unseal(dir: &Path, dest: &Path, mode: u32) -> io::Result<String> {
    use sha2::{Digest, Sha256};
    let mut key = [0u8; 44];
    File::open(dir.join("key"))?.read_exact(&mut key)?;
    let mut c = ChaCha20::new(key[..32].try_into().unwrap(), key[32..].try_into().unwrap(), 1);
    let mut input = File::open(dir.join("data"))?;
    let mut out = OpenOptions::new().write(true).create_new(true).mode(mode & 0o777).open(dest)?;
    let mut hash = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = input.read(&mut buf)?;
        if n == 0 {
            break;
        }
        c.apply(&mut buf[..n]);
        hash.update(&buf[..n]);
        out.write_all(&buf[..n])?;
    }
    out.sync_all()?;
    key.iter_mut().for_each(|b| *b = 0);
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Overwrites every byte of a file with random data, flushes it to the disk, then deletes it.
/// A file with other hard links is only overwritten if `even_if_linked` (the other names would see noise).
pub fn shred(p: &Path, even_if_linked: bool) -> io::Result<()> {
    use std::os::unix::fs::MetadataExt;
    let meta = std::fs::symlink_metadata(p)?;
    if meta.file_type().is_file() && (meta.nlink() <= 1 || even_if_linked) {
        let mut f = OpenOptions::new().write(true).custom_flags(libc::O_NOFOLLOW).open(p)?;
        let mut left = meta.len();
        let mut buf = vec![0u8; 1 << 16];
        f.seek(SeekFrom::Start(0))?;
        while left > 0 {
            let n = left.min(buf.len() as u64) as usize;
            random(&mut buf[..n])?;
            f.write_all(&buf[..n])?;
            left -= n as u64;
        }
        f.sync_all()?;
    }
    std::fs::remove_file(p)?;
    if let Some(parent) = p.parent() {
        if let Ok(d) = File::open(parent) {
            let _ = d.sync_all();
        }
    }
    Ok(())
}

/// Erases a sealed file for good: the key first (that alone makes the data unreadable), then the data.
pub fn erase(dir: &Path) -> io::Result<()> {
    for name in ["key", "data"] {
        let p = dir.join(name);
        if p.exists() {
            shred(&p, true)?;
        }
    }
    for e in std::fs::read_dir(dir)?.flatten() {
        let _ = shred(&e.path(), true);
    }
    std::fs::remove_dir(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc8439_vector() {
        let key: [u8; 32] = core::array::from_fn(|i| i as u8);
        let nonce = [0, 0, 0, 0, 0, 0, 0, 0x4a, 0, 0, 0, 0];
        let mut m = b"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.".to_vec();
        ChaCha20::new(&key, &nonce, 1).apply(&mut m);
        assert_eq!(&m[..16], &[0x6e, 0x2e, 0x35, 0x9a, 0x25, 0x68, 0xf9, 0x80, 0x41, 0xba, 0x07, 0x28, 0xdd, 0x0d, 0x69, 0x81]);
        assert_eq!(&m[m.len() - 2..], &[0x87, 0x4d]);
    }

    #[test]
    fn seal_unseal_erase() {
        let d = std::env::temp_dir().join(format!("vault-{}", std::process::id()));
        std::fs::create_dir_all(d.join("q")).unwrap();
        let src = d.join("evil.exe");
        let body: Vec<u8> = (0..200_000u32).map(|i| (i * 7) as u8).collect();
        std::fs::write(&src, &body).unwrap();
        let (size, sum) = seal(&src, &d.join("q")).unwrap();
        assert_eq!(size, body.len() as u64);
        let sealed = std::fs::read(d.join("q/data")).unwrap();
        assert_ne!(sealed, body);
        assert!(sealed.windows(16).all(|w| w != &body[..16]));
        shred(&src, false).unwrap();
        assert!(!src.exists());
        let back = d.join("back.exe");
        assert_eq!(unseal(&d.join("q"), &back, 0o600).unwrap(), sum);
        assert_eq!(std::fs::read(&back).unwrap(), body);
        erase(&d.join("q")).unwrap();
        assert!(!d.join("q").exists());
        std::fs::remove_dir_all(&d).unwrap();
    }
}
