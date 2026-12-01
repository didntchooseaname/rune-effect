use std::io::{self, ErrorKind, Read};
use std::time::{SystemTime, UNIX_EPOCH};

pub(crate) const MAX_HEAD: usize = 64 * 1024;
const MAX_HEADERS: usize = 128;
const MAX_LINE: usize = 4096;

pub(crate) struct Head {
    pub(crate) method: String,
    pub(crate) target: String,
    pub(crate) minor: u8,
    /// Lowercased names, in arrival order.
    pub(crate) headers: Vec<(String, String)>,
}

impl Head {
    pub(crate) fn values<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a str> + 'a {
        self.headers.iter().filter(move |(k, _)| k == name).map(|(_, v)| v.as_str())
    }

    fn has_token(&self, name: &str, token: &str) -> bool {
        self.values(name).flat_map(|v| v.split(',')).any(|t| t.trim().eq_ignore_ascii_case(token))
    }

    pub(crate) fn keep_alive(&self) -> bool {
        if self.minor == 0 {
            self.has_token("connection", "keep-alive")
        } else {
            !self.has_token("connection", "close")
        }
    }

    pub(crate) fn expects_continue(&self) -> bool {
        self.minor > 0 && self.values("expect").any(|v| v.trim().eq_ignore_ascii_case("100-continue"))
    }
}

/// A request the server answers itself, with this status, before closing the connection.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Reject(pub(crate) u16);

pub(crate) fn parse_head(buf: &[u8]) -> Result<Option<(Head, usize)>, Reject> {
    let mut headers = [httparse::EMPTY_HEADER; MAX_HEADERS];
    let mut req = httparse::Request::new(&mut headers);
    let len = match req.parse(buf) {
        Ok(httparse::Status::Complete(len)) => len,
        Ok(httparse::Status::Partial) if buf.len() >= MAX_HEAD => return Err(Reject(431)),
        Ok(httparse::Status::Partial) => return Ok(None),
        Err(httparse::Error::TooManyHeaders) => return Err(Reject(431)),
        Err(httparse::Error::Version) => return Err(Reject(505)),
        Err(_) => return Err(Reject(400)),
    };
    let head = Head {
        method: req.method.unwrap_or_default().to_owned(),
        target: req.path.unwrap_or_default().to_owned(),
        minor: req.version.unwrap_or(1),
        headers: req
            .headers
            .iter()
            .map(|h| (h.name.to_ascii_lowercase(), String::from_utf8_lossy(h.value).into_owned()))
            .collect(),
    };
    Ok(Some((head, len)))
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub(crate) enum Framing {
    Empty,
    Length(u64),
    Chunked,
}

/// RFC 9112 §6.3. A request that carries both lengths is refused rather than guessed.
pub(crate) fn framing(head: &Head) -> Result<Framing, Reject> {
    let codings: Vec<&str> = head.values("transfer-encoding").flat_map(|v| v.split(',')).map(str::trim).collect();
    let lengths: Vec<&str> = head.values("content-length").flat_map(|v| v.split(',')).map(str::trim).collect();
    if !codings.is_empty() {
        let chunked = codings.last().is_some_and(|c| c.eq_ignore_ascii_case("chunked"));
        return if chunked && lengths.is_empty() && head.minor > 0 { Ok(Framing::Chunked) } else { Err(Reject(400)) };
    }
    let Some(first) = lengths.first() else { return Ok(Framing::Empty) };
    if lengths.iter().any(|l| l != first) || first.is_empty() || !first.bytes().all(|b| b.is_ascii_digit()) {
        return Err(Reject(400));
    }
    first.parse().map(Framing::Length).map_err(|_| Reject(400))
}

/// A buffered reader that can hand back the bytes it read past what a caller consumed.
pub(crate) struct Reader<R> {
    inner: R,
    buf: Vec<u8>,
    pos: usize,
}

impl<R: Read> Reader<R> {
    pub(crate) fn new(inner: R) -> Self {
        Self { inner, buf: Vec::with_capacity(8192), pos: 0 }
    }

    pub(crate) fn buffered(&self) -> &[u8] {
        &self.buf[self.pos..]
    }

    pub(crate) fn consume(&mut self, n: usize) {
        self.pos = (self.pos + n).min(self.buf.len());
        if self.pos == self.buf.len() {
            self.buf.clear();
            self.pos = 0;
        }
    }

    /// Reads more bytes; false at end of stream.
    pub(crate) fn fill(&mut self) -> io::Result<bool> {
        if self.pos > 0 {
            self.buf.drain(..self.pos);
            self.pos = 0;
        }
        let start = self.buf.len();
        self.buf.resize(start + 16 * 1024, 0);
        loop {
            match self.inner.read(&mut self.buf[start..]) {
                Ok(n) => {
                    self.buf.truncate(start + n);
                    return Ok(n > 0);
                }
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(e) => {
                    self.buf.truncate(start);
                    return Err(e);
                }
            }
        }
    }

    /// The next head, `None` when the peer closed before sending one.
    pub(crate) fn head(&mut self) -> io::Result<Result<Option<Head>, Reject>> {
        loop {
            if !self.buffered().is_empty() {
                match parse_head(self.buffered()) {
                    Ok(Some((head, len))) => {
                        self.consume(len);
                        return Ok(Ok(Some(head)));
                    }
                    Ok(None) => {}
                    Err(reject) => return Ok(Err(reject)),
                }
            }
            if !self.fill()? {
                return if self.buffered().is_empty() { Ok(Ok(None)) } else { Ok(Err(Reject(400))) };
            }
        }
    }

    fn line(&mut self) -> io::Result<String> {
        loop {
            if let Some(end) = self.buffered().windows(2).position(|w| w == b"\r\n") {
                let line = String::from_utf8_lossy(&self.buffered()[..end]).into_owned();
                self.consume(end + 2);
                return Ok(line);
            }
            if self.buffered().len() > MAX_LINE {
                return Err(io::Error::new(ErrorKind::InvalidData, "a chunk line is too long"));
            }
            if !self.fill()? {
                return Err(io::Error::from(ErrorKind::UnexpectedEof));
            }
        }
    }

    /// Up to `max` buffered bytes, reading when none are buffered.
    fn take(&mut self, max: usize) -> io::Result<Vec<u8>> {
        if self.buffered().is_empty() && !self.fill()? {
            return Err(io::Error::from(ErrorKind::UnexpectedEof));
        }
        let n = self.buffered().len().min(max);
        let out = self.buffered()[..n].to_vec();
        self.consume(n);
        Ok(out)
    }
}

/// Decodes one request body. `Chunked` walks RFC 9112 §7.1 one step per call.
pub(crate) enum Body {
    Length(u64),
    ChunkSize,
    ChunkData(u64),
    ChunkEnd,
    Trailers,
    Done,
}

impl Body {
    pub(crate) fn new(framing: Framing) -> Self {
        match framing {
            Framing::Empty | Framing::Length(0) => Self::Done,
            Framing::Length(n) => Self::Length(n),
            Framing::Chunked => Self::ChunkSize,
        }
    }

    pub(crate) fn done(&self) -> bool {
        matches!(self, Self::Done)
    }

    /// The next piece of body, or `None` once the body ended.
    pub(crate) fn next<R: Read>(&mut self, r: &mut Reader<R>, max: usize) -> io::Result<Option<Vec<u8>>> {
        loop {
            match *self {
                Self::Done => return Ok(None),
                Self::Length(left) => {
                    let bytes = r.take(max.min(usize::try_from(left).unwrap_or(usize::MAX)))?;
                    let left = left - bytes.len() as u64;
                    *self = if left == 0 { Self::Done } else { Self::Length(left) };
                    return Ok(Some(bytes));
                }
                Self::ChunkSize => {
                    let line = r.line()?;
                    let digits = line.split(';').next().unwrap_or("").trim();
                    let size = u64::from_str_radix(digits, 16)
                        .map_err(|_| io::Error::new(ErrorKind::InvalidData, "invalid chunk size"))?;
                    *self = if size == 0 { Self::Trailers } else { Self::ChunkData(size) };
                }
                Self::ChunkData(left) => {
                    let bytes = r.take(max.min(usize::try_from(left).unwrap_or(usize::MAX)))?;
                    let left = left - bytes.len() as u64;
                    *self = if left == 0 { Self::ChunkEnd } else { Self::ChunkData(left) };
                    return Ok(Some(bytes));
                }
                Self::ChunkEnd => {
                    if !r.line()?.is_empty() {
                        return Err(io::Error::new(ErrorKind::InvalidData, "a chunk is longer than its size"));
                    }
                    *self = Self::ChunkSize;
                }
                Self::Trailers => {
                    if r.line()?.is_empty() {
                        *self = Self::Done;
                    }
                }
            }
        }
    }
}

pub(crate) fn valid_header(name: &str, value: &str) -> bool {
    let token = |b: u8| b.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&b);
    !name.is_empty() && name.bytes().all(token) && !value.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
}

pub(crate) fn reason(status: u16) -> &'static str {
    ureq::http::StatusCode::from_u16(status).ok().and_then(|s| s.canonical_reason()).unwrap_or("")
}

/// IMF-fixdate (RFC 9110 §5.6.7).
pub(crate) fn http_date(now: SystemTime) -> String {
    let secs = now.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    // Civil date from days since the epoch (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    const DAYS: [&str; 7] = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];
    const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    format!(
        "{}, {day:02} {} {year} {:02}:{:02}:{:02} GMT",
        DAYS[days.rem_euclid(7) as usize],
        MONTHS[(month - 1) as usize],
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}
