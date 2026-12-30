//! The framing rules: split on `\n`, drop a byte order mark before the first line, and keep no
//! line over the cap.

use crate::schema::schema;

/// True when `text` has more than `max` code points.
pub fn exceeds(text: &str, max: usize) -> bool {
    text.len() > max && text.chars().nth(max).is_some()
}

/// One wire line without its `\n`, or `None` for a line over the cap, which was not kept.
pub type Line = Option<String>;

/// One splitter reads one stream.
#[derive(Default)]
pub struct LineSplitter {
    buffer: String,
    /// The buffer's length as JavaScript counts it, so that both give up on a line at one point.
    units: usize,
    discarding: bool,
    started: bool,
}

impl LineSplitter {
    pub fn new() -> Self {
        Self::default()
    }

    fn finish(&mut self, tail: &str) -> Line {
        let mut line = std::mem::take(&mut self.buffer);
        line.push_str(tail);
        if !self.started && line.starts_with('\u{feff}') {
            line.remove(0);
        }
        let over = self.discarding || exceeds(&line, schema().limits.line);
        self.units = 0;
        self.discarding = false;
        self.started = true;
        (!over).then_some(line)
    }

    /// Feed text split anywhere. Returns the lines it completed.
    pub fn push(&mut self, chunk: &str) -> Vec<Line> {
        let mut lines = Vec::new();
        let mut rest = chunk;
        while let Some(newline) = rest.find('\n') {
            lines.push(self.finish(&rest[..newline]));
            rest = &rest[newline + 1..];
        }
        if !self.discarding {
            self.buffer.push_str(rest);
            self.units += rest.chars().map(char::len_utf16).sum::<usize>();
            // Certainly too long, whatever follows: stop holding it.
            if self.units > schema().limits.line * 2 {
                self.discarding = true;
                self.buffer = String::new();
                self.units = 0;
            }
        }
        lines
    }

    /// The stream closed: the unterminated last line, if there is one.
    pub fn end(&mut self) -> Vec<Line> {
        if self.buffer.is_empty() && !self.discarding {
            return Vec::new();
        }
        vec![self.finish("")]
    }
}
