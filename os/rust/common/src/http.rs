//! Just enough HTTP/1.1 for DoodleOS's local services: one request per connection, then close.
use std::io::{self, BufRead, Read, Write};

pub struct Request {
    pub method: String,
    pub path: String,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }
}

fn bad(msg: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, msg.to_string())
}

/// Reads the request line and headers (up to 64 KB, 100 headers) and a Content-Length body (up to max_body).
/// None when the other side closed without sending anything.
pub fn read_request<R: BufRead>(r: &mut R, max_body: usize) -> io::Result<Option<Request>> {
    let mut line = String::new();
    let mut total = 0usize;
    if r.read_line(&mut line)? == 0 {
        return Ok(None);
    }
    total += line.len();
    let mut parts = line.split_whitespace();
    let (method, path, version) = (parts.next(), parts.next(), parts.next());
    let (method, path) = match (method, path, version) {
        (Some(m), Some(p), Some(v)) if v.starts_with("HTTP/1.") => (m.to_string(), p.to_string()),
        _ => return Err(bad("bad request line")),
    };
    let mut headers = Vec::new();
    loop {
        let mut h = String::new();
        if r.read_line(&mut h)? == 0 {
            return Err(bad("headers cut short"));
        }
        total += h.len();
        if total > 65536 || headers.len() > 100 {
            return Err(bad("headers too large"));
        }
        let h = h.trim_end_matches(['\r', '\n']);
        if h.is_empty() {
            break;
        }
        let (k, v) = h.split_once(':').ok_or_else(|| bad("bad header"))?;
        headers.push((k.trim().to_string(), v.trim().to_string()));
    }
    let mut req = Request { method, path, headers, body: Vec::new() };
    if req.header("Transfer-Encoding").is_some() {
        return Err(bad("chunked requests aren't supported"));
    }
    let n: usize = match req.header("Content-Length") {
        Some(v) => v.parse().map_err(|_| bad("bad Content-Length"))?,
        None => 0,
    };
    if n > max_body {
        return Err(bad("body too large"));
    }
    req.body = vec![0; n];
    r.read_exact(&mut req.body)?;
    Ok(Some(req))
}

pub fn reason(code: u16) -> &'static str {
    match code {
        200 => "OK",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        413 => "Payload Too Large",
        500 => "Internal Server Error",
        502 => "Bad Gateway",
        503 => "Service Unavailable",
        _ => "Status",
    }
}

pub fn respond<W: Write>(w: &mut W, code: u16, ctype: &str, body: &[u8]) -> io::Result<()> {
    write!(w, "HTTP/1.1 {code} {}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", reason(code), body.len())?;
    w.write_all(body)?;
    w.flush()
}

/// OpenAI-style error: {"error": {"message", "code"}}
pub fn error<W: Write>(w: &mut W, code: u16, msg: &str) -> io::Result<()> {
    let body = serde_json::json!({"error": {"message": msg, "code": code}}).to_string();
    respond(w, code, "application/json", body.as_bytes())
}

pub struct Response {
    pub status: u16,
    pub headers: Vec<(String, String)>,
}

impl Response {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }
}

/// Reads a response's status line and headers; the body is what's left in the reader.
pub fn read_response_head<R: BufRead>(r: &mut R) -> io::Result<Response> {
    let mut line = String::new();
    r.read_line(&mut line)?;
    let status = line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .ok_or_else(|| bad("bad status line"))?;
    let mut headers = Vec::new();
    loop {
        let mut h = String::new();
        if r.read_line(&mut h)? == 0 {
            break;
        }
        let h = h.trim_end_matches(['\r', '\n']);
        if h.is_empty() {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            headers.push((k.trim().to_string(), v.trim().to_string()));
        }
        if headers.len() > 200 {
            return Err(bad("too many headers"));
        }
    }
    Ok(Response { status, headers })
}

/// A whole small response body (Content-Length, chunked, or until the connection closes).
pub fn read_body<R: BufRead>(r: &mut R, head: &Response, max: usize) -> io::Result<Vec<u8>> {
    let mut out = Vec::new();
    if head.header("Transfer-Encoding").map(|v| v.eq_ignore_ascii_case("chunked")).unwrap_or(false) {
        loop {
            let mut size = String::new();
            r.read_line(&mut size)?;
            let n = usize::from_str_radix(size.trim().split(';').next().unwrap_or(""), 16).map_err(|_| bad("bad chunk"))?;
            if n == 0 {
                break;
            }
            if out.len() + n > max {
                return Err(bad("response too large"));
            }
            let start = out.len();
            out.resize(start + n, 0);
            r.read_exact(&mut out[start..])?;
            let mut crlf = [0u8; 2];
            r.read_exact(&mut crlf)?;
        }
    } else if let Some(n) = head.header("Content-Length").and_then(|v| v.parse::<usize>().ok()) {
        if n > max {
            return Err(bad("response too large"));
        }
        out.resize(n, 0);
        r.read_exact(&mut out)?;
    } else {
        r.take(max as u64).read_to_end(&mut out)?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn parses_a_post() {
        let raw = b"POST /v1/chat/completions HTTP/1.1\r\nHost: ai\r\nContent-Length: 2\r\n\r\n{}";
        let r = read_request(&mut Cursor::new(&raw[..]), 100).unwrap().unwrap();
        assert_eq!(r.method, "POST");
        assert_eq!(r.path, "/v1/chat/completions");
        assert_eq!(r.header("host"), Some("ai"));
        assert_eq!(r.body, b"{}");
    }

    #[test]
    fn refuses_big_bodies_and_junk() {
        let raw = b"POST / HTTP/1.1\r\nContent-Length: 999\r\n\r\n";
        assert!(read_request(&mut Cursor::new(&raw[..]), 100).is_err());
        assert!(read_request(&mut Cursor::new(&b"hello\r\n\r\n"[..]), 100).is_err());
        assert!(read_request(&mut Cursor::new(&b""[..]), 100).unwrap().is_none());
    }

    #[test]
    fn reads_chunked_bodies() {
        let raw = b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n";
        let mut c = Cursor::new(&raw[..]);
        let h = read_response_head(&mut c).unwrap();
        assert_eq!(h.status, 200);
        assert_eq!(read_body(&mut c, &h, 100).unwrap(), b"abcde");
    }
}
