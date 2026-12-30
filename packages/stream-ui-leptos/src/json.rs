//! Reads one wire line the way `JSON.parse` does.
//!
//! `serde_json` is not used for the stream: it refuses a whole line for `1e999`, for a lone
//! surrogate escape and for nesting past 128 levels, where `JSON.parse` accepts the line and the
//! TypeScript store then rejects only the value. This reader keeps those lines. It is iterative,
//! and it drops what is nested deeper than any operation can use, so a hostile line cannot
//! overflow the small WebAssembly stack.
//!
//! The one difference left: a lone surrogate becomes U+FFFD, since a Rust string cannot hold it.

/// Containers below this level are checked for syntax but kept empty. The deepest value the
/// store reads is a cell: `op.props.rows[i][j]`, four containers down.
const KEPT_DEPTH: usize = 8;

#[derive(Debug, PartialEq)]
pub enum Json {
    Null,
    Bool(bool),
    /// May be infinite, as in JavaScript.
    Number(f64),
    String(String),
    Array(Vec<Json>),
    /// In JavaScript's property order.
    Object(Vec<(String, Json)>),
}

impl Json {
    pub fn get(&self, key: &str) -> Option<&Json> {
        match self {
            Json::Object(entries) => entries.iter().find(|(name, _)| name == key).map(|(_, value)| value),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Json::String(text) => Some(text),
            _ => None,
        }
    }
}

struct Reader<'a> {
    text: &'a str,
    at: usize,
}

/// An array or object still being read.
enum Open {
    Array(Vec<Json>),
    Object {
        entries: Vec<(String, Json)>,
        index: std::collections::HashMap<String, usize>,
        key: String,
    },
}

pub fn parse(text: &str) -> Option<Json> {
    let mut reader = Reader { text, at: 0 };
    let mut open: Vec<Open> = Vec::new();

    loop {
        reader.space();
        let mut value = match reader.peek()? {
            b'[' => {
                reader.at += 1;
                reader.space();
                if reader.eat(b']') {
                    Json::Array(Vec::new())
                } else {
                    open.push(Open::Array(Vec::new()));
                    continue;
                }
            }
            b'{' => {
                reader.at += 1;
                reader.space();
                if reader.eat(b'}') {
                    Json::Object(Vec::new())
                } else {
                    let key = reader.key()?;
                    open.push(Open::Object {
                        entries: Vec::new(),
                        index: Default::default(),
                        key,
                    });
                    continue;
                }
            }
            b'"' => Json::String(reader.string()?),
            b't' => reader.word("true", Json::Bool(true))?,
            b'f' => reader.word("false", Json::Bool(false))?,
            b'n' => reader.word("null", Json::Null)?,
            _ => Json::Number(reader.number()?),
        };

        // Put the value where it belongs, closing every container it completes.
        loop {
            reader.space();
            let depth = open.len();
            let Some(top) = open.last_mut() else {
                return (reader.at == reader.text.len()).then_some(value);
            };
            let keep = depth <= KEPT_DEPTH;
            match top {
                Open::Array(items) => {
                    if keep {
                        items.push(value);
                    }
                    if reader.eat(b',') {
                        break;
                    }
                    if !reader.eat(b']') {
                        return None;
                    }
                    value = Json::Array(std::mem::take(items));
                }
                Open::Object { entries, index, key } => {
                    if keep {
                        // A repeated key keeps its first place and takes the last value.
                        match index.get(key) {
                            Some(&at) => entries[at].1 = value,
                            None => {
                                index.insert(key.clone(), entries.len());
                                entries.push((std::mem::take(key), value));
                            }
                        }
                    }
                    if reader.eat(b',') {
                        reader.space();
                        *key = reader.key()?;
                        break;
                    }
                    if !reader.eat(b'}') {
                        return None;
                    }
                    value = Json::Object(property_order(std::mem::take(entries)));
                }
            }
            open.pop();
        }
    }
}

/// JavaScript lists array-index keys first, in numeric order, which decides the order of the
/// diagnostics for unknown props.
fn property_order(entries: Vec<(String, Json)>) -> Vec<(String, Json)> {
    let index = |key: &str| key.parse::<u32>().ok().filter(|n| *n < u32::MAX && n.to_string() == key);
    if !entries.iter().any(|(key, _)| index(key).is_some()) {
        return entries;
    }
    let (mut numbered, named): (Vec<_>, Vec<_>) = entries.into_iter().partition(|(key, _)| index(key).is_some());
    numbered.sort_by_key(|(key, _)| index(key));
    numbered.extend(named);
    numbered
}

impl Reader<'_> {
    fn peek(&self) -> Option<u8> {
        self.text.as_bytes().get(self.at).copied()
    }

    fn eat(&mut self, byte: u8) -> bool {
        let found = self.peek() == Some(byte);
        if found {
            self.at += 1;
        }
        found
    }

    fn space(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.at += 1;
        }
    }

    fn word(&mut self, word: &str, value: Json) -> Option<Json> {
        self.text[self.at..].starts_with(word).then(|| {
            self.at += word.len();
            value
        })
    }

    /// An object key and the colon after it.
    fn key(&mut self) -> Option<String> {
        if self.peek()? != b'"' {
            return None;
        }
        let key = self.string()?;
        self.space();
        self.eat(b':').then_some(key)
    }

    fn digits(&mut self) -> Option<()> {
        let start = self.at;
        while matches!(self.peek(), Some(b'0'..=b'9')) {
            self.at += 1;
        }
        (self.at > start).then_some(())
    }

    fn number(&mut self) -> Option<f64> {
        let start = self.at;
        self.eat(b'-');
        if !self.eat(b'0') {
            self.digits()?;
        }
        if self.eat(b'.') {
            self.digits()?;
        }
        if self.eat(b'e') || self.eat(b'E') {
            let _ = self.eat(b'+') || self.eat(b'-');
            self.digits()?;
        }
        // Rust reads a number too large for a double as infinity, as `JSON.parse` does.
        self.text[start..self.at].parse().ok()
    }

    fn hex(&mut self) -> Option<u16> {
        let digits = self.text.get(self.at..self.at + 4)?;
        if !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        self.at += 4;
        u16::from_str_radix(digits, 16).ok()
    }

    fn string(&mut self) -> Option<String> {
        self.at += 1;
        let mut out = String::new();
        // A `\u` high surrogate waiting for its other half.
        let mut high: Option<u16> = None;
        loop {
            let start = self.at;
            while !matches!(self.peek()?, b'"' | b'\\' | 0..=0x1f) {
                self.at += 1;
            }
            let plain = &self.text[start..self.at];
            if !plain.is_empty() && high.take().is_some() {
                out.push(char::REPLACEMENT_CHARACTER);
            }
            out.push_str(plain);

            let byte = self.peek()?;
            self.at += 1;
            if byte < 0x20 {
                return None;
            }
            if byte == b'"' {
                if high.is_some() {
                    out.push(char::REPLACEMENT_CHARACTER);
                }
                return Some(out);
            }

            let escape = self.peek()?;
            self.at += 1;
            if escape == b'u' {
                let unit = self.hex()?;
                if let Some(first) = high.take() {
                    if (0xdc00..0xe000).contains(&unit) {
                        out.extend(char::decode_utf16([first, unit]).map(|c| c.unwrap_or(char::REPLACEMENT_CHARACTER)));
                        continue;
                    }
                    out.push(char::REPLACEMENT_CHARACTER);
                }
                if (0xd800..0xdc00).contains(&unit) {
                    high = Some(unit);
                } else {
                    out.push(char::from_u32(unit.into()).unwrap_or(char::REPLACEMENT_CHARACTER));
                }
                continue;
            }
            if high.take().is_some() {
                out.push(char::REPLACEMENT_CHARACTER);
            }
            out.push(match escape {
                b'"' => '"',
                b'\\' => '\\',
                b'/' => '/',
                b'b' => '\u{8}',
                b'f' => '\u{c}',
                b'n' => '\n',
                b'r' => '\r',
                b't' => '\t',
                _ => return None,
            });
        }
    }
}
