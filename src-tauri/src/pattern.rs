//! Lua 5.4 patterns for control panel programs: `string.find`, `string.match`, `string.gmatch` and
//! `string.gsub`, done in Rust the way `lstrlib.c` does them, with one difference: every few thousand steps
//! the matcher asks whether the run was stopped. Lua checks for a stop between its own steps only, and a
//! pattern on a long text may take minutes inside one call of the C functions, so ■ could not stop it.
//! The behaviour is the same as Lua's: the tests run the same cases through both and compare.

use mlua::{Function, Lua, LuaString, MultiValue, Table, Value};
use std::cell::RefCell;
use std::ops::Range;
use std::rc::Rc;

/// Nesting of `match` calls Lua allows (`MAXCCALLS` in lstrlib.c).
const MAX_DEPTH: usize = 200;
/// Captures in one pattern (`LUA_MAXCAPTURES`).
const MAX_CAPTURES: usize = 32;
const CAP_UNFINISHED: isize = -1;
const CAP_POSITION: isize = -2;
/// Characters that make a pattern more than plain text.
const SPECIALS: &[u8] = b"^$*+?.([%-";
/// How often the matcher asks whether to stop (in steps).
const CHECK_EVERY: u32 = 4096;
/// Largest result `gsub` builds (the program's own memory has the same limit).
const MAX_RESULT: usize = 64 << 20;

pub enum Error {
    /// The run was stopped.
    Stopped,
    /// A mistake in the pattern or the arguments, as Lua words it.
    Bad(String),
}

fn bad(msg: impl Into<String>) -> Error {
    Error::Bad(msg.into())
}

/// A capture: a piece of the text or, for `()`, a position (counted from 1).
enum Cap {
    Text(Range<usize>),
    Position(usize),
}

struct Matcher<'a> {
    src: &'a [u8],
    pat: &'a [u8],
    level: usize,
    capture: [(usize, isize); MAX_CAPTURES],
    depth: usize,
    steps: u32,
    stop: &'a dyn Fn() -> bool,
}

impl<'a> Matcher<'a> {
    fn new(src: &'a [u8], pat: &'a [u8], stop: &'a dyn Fn() -> bool) -> Self {
        Matcher { src, pat, level: 0, capture: [(0, 0); MAX_CAPTURES], depth: 0, steps: 0, stop }
    }

    /// Before each try at a new place (`reprepstate`); the count of steps goes on.
    fn reset(&mut self) {
        self.level = 0;
        self.depth = 0;
    }

    fn tick(&mut self) -> Result<(), Error> {
        self.steps = self.steps.wrapping_add(1);
        if self.steps.is_multiple_of(CHECK_EVERY) && (self.stop)() {
            return Err(Error::Stopped);
        }
        Ok(())
    }

    /// End of the single-character class that starts at `p`.
    fn class_end(&self, mut p: usize) -> Result<usize, Error> {
        let pat = self.pat;
        let c = pat[p];
        p += 1;
        if c == b'%' {
            if p >= pat.len() {
                return Err(bad("malformed pattern (ends with '%')"));
            }
            return Ok(p + 1);
        }
        if c == b'[' {
            if pat.get(p) == Some(&b'^') {
                p += 1;
            }
            // the first character of a set is taken as it is, so "[]]" is a set of "]"
            loop {
                if p >= pat.len() {
                    return Err(bad("malformed pattern (missing ']')"));
                }
                let cc = pat[p];
                p += 1;
                if cc == b'%' && p < pat.len() {
                    p += 1;
                }
                if pat.get(p) == Some(&b']') {
                    return Ok(p + 1);
                }
            }
        }
        Ok(p)
    }

    fn single_match(&self, s: usize, p: usize, ep: usize) -> bool {
        let Some(&c) = self.src.get(s) else { return false };
        match self.pat[p] {
            b'.' => true,
            b'%' => class_matches(c, self.pat[p + 1]),
            b'[' => self.in_set(c, p, ep - 1),
            x => x == c,
        }
    }

    /// Whether `c` is in the set `[...]` from `p` (the '[') to `ec` (the ']').
    fn in_set(&self, c: u8, mut p: usize, ec: usize) -> bool {
        let pat = self.pat;
        let mut yes = true;
        if pat[p + 1] == b'^' {
            yes = false;
            p += 1;
        }
        loop {
            p += 1;
            if p >= ec {
                return !yes;
            }
            if pat[p] == b'%' {
                p += 1;
                if class_matches(c, pat[p]) {
                    return yes;
                }
            } else if pat[p + 1] == b'-' && p + 2 < ec {
                p += 2;
                if pat[p - 2] <= c && c <= pat[p] {
                    return yes;
                }
            } else if pat[p] == c {
                return yes;
            }
        }
    }

    fn do_match(&mut self, s: usize, p: usize) -> Result<Option<usize>, Error> {
        if self.depth >= MAX_DEPTH {
            return Err(bad("pattern too complex"));
        }
        self.depth += 1;
        let r = self.match_here(s, p);
        self.depth -= 1;
        r
    }

    fn match_here(&mut self, mut s: usize, mut p: usize) -> Result<Option<usize>, Error> {
        let plen = self.pat.len();
        loop {
            self.tick()?;
            if p == plen {
                return Ok(Some(s));
            }
            let next = self.pat.get(p + 1).copied();
            match (self.pat[p], next) {
                (b'(', Some(b')')) => return self.start_capture(s, p + 2, CAP_POSITION),
                (b'(', _) => return self.start_capture(s, p + 1, CAP_UNFINISHED),
                (b')', _) => return self.end_capture(s, p + 1),
                (b'$', None) => return Ok((s == self.src.len()).then_some(s)),
                (b'%', Some(b'b')) => match self.match_balance(s, p + 2)? {
                    Some(e) => {
                        s = e;
                        p += 4;
                        continue;
                    }
                    None => return Ok(None),
                },
                (b'%', Some(b'f')) => {
                    p += 2;
                    if self.pat.get(p) != Some(&b'[') {
                        return Err(bad("missing '[' after '%f' in pattern"));
                    }
                    let ep = self.class_end(p)?;
                    let before = if s == 0 { 0 } else { self.src[s - 1] };
                    let here = self.src.get(s).copied().unwrap_or(0);
                    if !self.in_set(before, p, ep - 1) && self.in_set(here, p, ep - 1) {
                        p = ep;
                        continue;
                    }
                    return Ok(None);
                }
                (b'%', Some(d)) if d.is_ascii_digit() => match self.match_capture(s, d)? {
                    Some(e) => {
                        s = e;
                        p += 2;
                        continue;
                    }
                    None => return Ok(None),
                },
                _ => {}
            }
            let ep = self.class_end(p)?;
            let after = self.pat.get(ep).copied();
            if !self.single_match(s, p, ep) {
                // a class that may be absent ('*', '?', '-'): go on without it
                if matches!(after, Some(b'*' | b'?' | b'-')) {
                    p = ep + 1;
                    continue;
                }
                return Ok(None);
            }
            match after {
                Some(b'?') => {
                    if let Some(e) = self.do_match(s + 1, ep + 1)? {
                        return Ok(Some(e));
                    }
                    p = ep + 1;
                }
                Some(b'+') => return self.max_expand(s + 1, p, ep),
                Some(b'*') => return self.max_expand(s, p, ep),
                Some(b'-') => return self.min_expand(s, p, ep),
                _ => {
                    s += 1;
                    p = ep;
                }
            }
        }
    }

    fn max_expand(&mut self, s: usize, p: usize, ep: usize) -> Result<Option<usize>, Error> {
        let mut i = 0;
        while self.single_match(s + i, p, ep) {
            self.tick()?;
            i += 1;
        }
        loop {
            if let Some(e) = self.do_match(s + i, ep + 1)? {
                return Ok(Some(e));
            }
            if i == 0 {
                return Ok(None);
            }
            i -= 1;
        }
    }

    fn min_expand(&mut self, mut s: usize, p: usize, ep: usize) -> Result<Option<usize>, Error> {
        loop {
            if let Some(e) = self.do_match(s, ep + 1)? {
                return Ok(Some(e));
            }
            if !self.single_match(s, p, ep) {
                return Ok(None);
            }
            s += 1;
        }
    }

    fn start_capture(&mut self, s: usize, p: usize, what: isize) -> Result<Option<usize>, Error> {
        if self.level >= MAX_CAPTURES {
            return Err(bad("too many captures"));
        }
        self.capture[self.level] = (s, what);
        self.level += 1;
        let r = self.do_match(s, p)?;
        if r.is_none() {
            self.level -= 1;
        }
        Ok(r)
    }

    fn end_capture(&mut self, s: usize, p: usize) -> Result<Option<usize>, Error> {
        let l = (0..self.level)
            .rev()
            .find(|&l| self.capture[l].1 == CAP_UNFINISHED)
            .ok_or_else(|| bad("invalid pattern capture"))?;
        self.capture[l].1 = (s - self.capture[l].0) as isize;
        let r = self.do_match(s, p)?;
        if r.is_none() {
            self.capture[l].1 = CAP_UNFINISHED;
        }
        Ok(r)
    }

    fn match_balance(&mut self, s: usize, p: usize) -> Result<Option<usize>, Error> {
        if p + 1 >= self.pat.len() {
            return Err(bad("malformed pattern (missing arguments to '%b')"));
        }
        let (open, close) = (self.pat[p], self.pat[p + 1]);
        if self.src.get(s) != Some(&open) {
            return Ok(None);
        }
        let mut depth = 1;
        for i in s + 1..self.src.len() {
            self.tick()?;
            let c = self.src[i];
            if c == close {
                depth -= 1;
                if depth == 0 {
                    return Ok(Some(i + 1));
                }
            } else if c == open {
                depth += 1;
            }
        }
        Ok(None)
    }

    /// `%1`…`%9`: the same text as that capture again.
    fn match_capture(&mut self, s: usize, digit: u8) -> Result<Option<usize>, Error> {
        let l = digit as isize - b'1' as isize;
        if l < 0 || l as usize >= self.level || self.capture[l as usize].1 == CAP_UNFINISHED {
            return Err(bad(format!("invalid capture index %{}", l + 1)));
        }
        let (init, len) = self.capture[l as usize];
        // a position capture has no text: Lua finds nothing there either
        let Ok(len) = usize::try_from(len) else { return Ok(None) };
        let fits = self.src.len() - s >= len && self.src[init..init + len] == self.src[s..s + len];
        Ok(fits.then_some(s + len))
    }

    /// Capture `i` of a match `s..e`; with no captures in the pattern, capture 0 is the whole match.
    fn one_capture(&self, i: usize, s: usize, e: usize) -> Result<Cap, Error> {
        if i >= self.level {
            if i == 0 {
                return Ok(Cap::Text(s..e));
            }
            return Err(bad(format!("invalid capture index %{}", i + 1)));
        }
        let (init, len) = self.capture[i];
        match len {
            CAP_UNFINISHED => Err(bad("unfinished capture")),
            CAP_POSITION => Ok(Cap::Position(init + 1)),
            len => Ok(Cap::Text(init..init + len as usize)),
        }
    }

    /// What a match gives back: its captures, or the whole match if there are none.
    fn captures(&self, s: usize, e: usize, whole: bool) -> Result<Vec<Cap>, Error> {
        let n = if self.level == 0 && whole { 1 } else { self.level };
        (0..n).map(|i| self.one_capture(i, s, e)).collect()
    }
}

/// `%a`, `%d`, … in the C locale, as Lua has them; an upper-case letter is the complement.
fn class_matches(c: u8, class: u8) -> bool {
    let yes = match class.to_ascii_lowercase() {
        b'a' => c.is_ascii_alphabetic(),
        b'c' => c.is_ascii_control(),
        b'd' => c.is_ascii_digit(),
        b'g' => c.is_ascii_graphic(),
        b'l' => c.is_ascii_lowercase(),
        b'p' => c.is_ascii_punctuation(),
        // C's isspace takes the vertical tab too
        b's' => matches!(c, b' ' | b'\t' | b'\n' | 0x0b | 0x0c | b'\r'),
        b'u' => c.is_ascii_uppercase(),
        b'w' => c.is_ascii_alphanumeric(),
        b'x' => c.is_ascii_hexdigit(),
        // the zero byte: an old class Lua 5.4 still has
        b'z' => c == 0,
        _ => return class == c,
    };
    if class.is_ascii_uppercase() { !yes } else { yes }
}

/// A position argument as Lua reads it (`posrelatI`): from 1, negative from the end; the result counts from 1.
fn position(pos: i64, len: usize) -> usize {
    let len = len as i64;
    if pos > 0 {
        pos as usize
    } else if pos == 0 || pos < -len {
        1
    } else {
        (len + pos + 1) as usize
    }
}

// ---------- the functions Lua programs call ----------

fn to_lua(e: Error) -> mlua::Error {
    match e {
        Error::Stopped => mlua::Error::runtime(crate::pult::stopped_text()),
        Error::Bad(msg) => mlua::Error::runtime(msg),
    }
}

/// A string argument: a string or a number, as Lua's string functions take them.
fn text_arg(lua: &Lua, v: Value, n: usize, f: &str) -> mlua::Result<Vec<u8>> {
    let kind = v.type_name();
    match lua.coerce_string(v)? {
        Some(s) => Ok(s.as_bytes().to_vec()),
        None => Err(mlua::Error::runtime(format!("bad argument #{n} to '{f}' (string expected, got {kind})"))),
    }
}

fn int_arg(lua: &Lua, v: Value, n: usize, f: &str, default: i64) -> mlua::Result<i64> {
    if v.is_nil() {
        return Ok(default);
    }
    let kind = v.type_name();
    lua.coerce_integer(v)?
        .ok_or_else(|| mlua::Error::runtime(format!("bad argument #{n} to '{f}' (number expected, got {kind})")))
}

fn cap_value(lua: &Lua, src: &[u8], c: &Cap) -> mlua::Result<Value> {
    Ok(match c {
        Cap::Text(r) => Value::String(lua.create_string(&src[r.clone()])?),
        Cap::Position(p) => Value::Integer(*p as i64),
    })
}

fn cap_values(lua: &Lua, src: &[u8], caps: &[Cap]) -> mlua::Result<MultiValue> {
    caps.iter().map(|c| cap_value(lua, src, c)).collect()
}

/// `string.find` (`find`) and `string.match` (not `find`), as `str_find_aux` in lstrlib.c.
fn find_aux(lua: &Lua, args: (Value, Value, Value, Value), find: bool, stop: &dyn Fn() -> bool) -> mlua::Result<MultiValue> {
    let f = if find { "find" } else { "match" };
    let src = text_arg(lua, args.0, 1, f)?;
    let pat = text_arg(lua, args.1, 2, f)?;
    let init = position(int_arg(lua, args.2, 3, f, 1)?, src.len()) - 1;
    if init > src.len() {
        return Ok(MultiValue::from_iter([Value::Nil]));
    }
    // the 4th argument counts as Lua counts truth: anything but nil and false
    let asked_plain = !matches!(args.3, Value::Nil | Value::Boolean(false));
    if find && (asked_plain || !pat.iter().any(|c| SPECIALS.contains(c))) {
        // an empty pattern is found right where the search starts, even at the very end of the text
        let at = if pat.is_empty() { Some(0) } else { src[init..].windows(pat.len()).position(|w| w == pat.as_slice()) };
        return Ok(match at {
            Some(i) => MultiValue::from_iter([Value::Integer((init + i + 1) as i64), Value::Integer((init + i + pat.len()) as i64)]),
            None => MultiValue::from_iter([Value::Nil]),
        });
    }
    let anchor = pat.first() == Some(&b'^');
    let p = if anchor { &pat[1..] } else { &pat[..] };
    let mut m = Matcher::new(&src, p, stop);
    let mut s = init;
    loop {
        m.reset();
        if let Some(e) = m.do_match(s, 0).map_err(to_lua)? {
            let caps = m.captures(s, e, !find).map_err(to_lua)?;
            let mut out = cap_values(lua, &src, &caps)?;
            if find {
                out.push_front(Value::Integer(e as i64));
                out.push_front(Value::Integer((s + 1) as i64));
            }
            return Ok(out);
        }
        s += 1;
        if anchor || s > src.len() {
            return Ok(MultiValue::from_iter([Value::Nil]));
        }
        m.tick().map_err(to_lua)?;
    }
}

/// `string.gmatch`: the next match each call, as `gmatch_aux` in lstrlib.c.
fn gmatch(lua: &Lua, args: (Value, Value, Value), stop: Rc<dyn Fn() -> bool>) -> mlua::Result<Function> {
    let src = text_arg(lua, args.0, 1, "gmatch")?;
    let pat = text_arg(lua, args.1, 2, "gmatch")?;
    let mut init = position(int_arg(lua, args.2, 3, "gmatch", 1)?, src.len()) - 1;
    if init > src.len() {
        init = src.len() + 1;
    }
    // where the next try starts and where the last match ended
    let state = RefCell::new((init, None::<usize>));
    lua.create_function(move |lua, ()| {
        let (mut s, last) = *state.borrow();
        let mut m = Matcher::new(&src, &pat, &*stop);
        while s <= src.len() {
            m.reset();
            if let Some(e) = m.do_match(s, 0).map_err(to_lua)?
                && Some(e) != last
            {
                *state.borrow_mut() = (e, Some(e));
                let caps = m.captures(s, e, true).map_err(to_lua)?;
                return cap_values(lua, &src, &caps);
            }
            s += 1;
            m.tick().map_err(to_lua)?;
        }
        *state.borrow_mut() = (s, last);
        Ok(MultiValue::from_iter([Value::Nil]))
    })
}

/// `string.gsub`, as `str_gsub` in lstrlib.c.
fn gsub(lua: &Lua, args: (Value, Value, Value, Value), stop: &dyn Fn() -> bool) -> mlua::Result<(LuaString, i64)> {
    let src = text_arg(lua, args.0, 1, "gsub")?;
    let pat = text_arg(lua, args.1, 2, "gsub")?;
    let repl = args.2;
    if !matches!(repl, Value::String(_) | Value::Integer(_) | Value::Number(_) | Value::Table(_) | Value::Function(_)) {
        return Err(mlua::Error::runtime(format!(
            "bad argument #3 to 'gsub' (string/function/table expected, got {})",
            repl.type_name()
        )));
    }
    let max = int_arg(lua, args.3, 4, "gsub", src.len() as i64 + 1)?;
    let repl_text = match &repl {
        Value::Table(_) | Value::Function(_) => None,
        v => lua.coerce_string(v.clone())?.map(|s| s.as_bytes().to_vec()),
    };
    let anchor = pat.first() == Some(&b'^');
    let p = if anchor { &pat[1..] } else { &pat[..] };
    let mut m = Matcher::new(&src, p, stop);
    let mut out: Vec<u8> = Vec::new();
    let (mut s, mut last, mut n) = (0usize, None::<usize>, 0i64);
    while n < max {
        m.reset();
        match m.do_match(s, 0).map_err(to_lua)? {
            Some(e) if Some(e) != last => {
                n += 1;
                add_value(lua, &m, s, e, &repl, repl_text.as_deref(), &mut out)?;
                s = e;
                last = Some(e);
            }
            _ if s < src.len() => {
                out.push(src[s]);
                s += 1;
            }
            _ => break,
        }
        if out.len() > MAX_RESULT {
            return Err(mlua::Error::runtime(crate::i18n::tr("gsub: результат больше 64 МБ")));
        }
        if anchor {
            break;
        }
        m.tick().map_err(to_lua)?;
    }
    out.extend_from_slice(&src[s..]);
    Ok((lua.create_string(&out)?, n))
}

/// The replacement of one match `s..e` (`add_value` / `add_s` in lstrlib.c); `text`: the replacement
/// string, `None` for a table or a function.
fn add_value(lua: &Lua, m: &Matcher, s: usize, e: usize, repl: &Value, text: Option<&[u8]>, out: &mut Vec<u8>) -> mlua::Result<()> {
    let src = m.src;
    if let Some(r) = text {
        let mut i = 0;
        while i < r.len() {
            let c = r[i];
            i += 1;
            if c != b'%' {
                out.push(c);
                continue;
            }
            match r.get(i).copied() {
                Some(b'%') => out.push(b'%'),
                Some(b'0') => out.extend_from_slice(&src[s..e]),
                Some(d) if d.is_ascii_digit() => match m.one_capture((d - b'1') as usize, s, e).map_err(to_lua)? {
                    Cap::Text(r) => out.extend_from_slice(&src[r]),
                    Cap::Position(p) => out.extend_from_slice(p.to_string().as_bytes()),
                },
                _ => return Err(mlua::Error::runtime("invalid use of '%' in replacement string")),
            }
            i += 1;
        }
        return Ok(());
    }
    let v: Value = match repl {
        Value::Function(f) => {
            let caps = m.captures(s, e, true).map_err(to_lua)?;
            f.call::<Value>(cap_values(lua, src, &caps)?)?
        }
        Value::Table(t) => {
            let key = cap_value(lua, src, &m.one_capture(0, s, e).map_err(to_lua)?)?;
            Table::get::<Value>(t, key)?
        }
        _ => Value::Nil,
    };
    match v {
        // nil or false: the match stays as it was
        Value::Nil | Value::Boolean(false) => out.extend_from_slice(&src[s..e]),
        Value::String(_) | Value::Integer(_) | Value::Number(_) => {
            if let Some(t) = lua.coerce_string(v)? {
                out.extend_from_slice(&t.as_bytes());
            }
        }
        other => return Err(mlua::Error::runtime(format!("invalid replacement value (a {})", other.type_name()))),
    }
    Ok(())
}

/// Put the four pattern functions into the program's `string` table (method calls such as `s:find(p)` use
/// the same table). `stop` says whether the run was stopped.
pub fn install(lua: &Lua, stop: impl Fn() -> bool + 'static) -> mlua::Result<()> {
    let stop: Rc<dyn Fn() -> bool> = Rc::new(stop);
    let string: Table = lua.globals().get("string")?;
    let st = stop.clone();
    string.set("find", lua.create_function(move |lua, args| find_aux(lua, args, true, &*st))?)?;
    let st = stop.clone();
    string.set("match", lua.create_function(move |lua, args| find_aux(lua, args, false, &*st))?)?;
    let st = stop.clone();
    string.set("gmatch", lua.create_function(move |lua, args| gmatch(lua, args, st.clone()))?)?;
    let st = stop;
    string.set("gsub", lua.create_function(move |lua, args| gsub(lua, args, &*st))?)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use mlua::{LuaOptions, StdLib};
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};

    fn lua() -> Lua {
        Lua::new_with(StdLib::STRING | StdLib::TABLE | StdLib::MATH, LuaOptions::default()).unwrap()
    }

    /// Every case through `string.find`, `match`, `gmatch` and `gsub`, written down as text; an error is
    /// written as "ERR" (the wording of messages may differ, whether there is an error may not).
    const CASES: &str = r##"
        local out = {}
        local function rec(...)
            local t = table.pack(...)
            for i = 1, t.n do t[i] = type(t[i]) .. ":" .. tostring(t[i]) end
            out[#out + 1] = table.concat(t, ",")
        end
        local function try(f, ...)
            local r = table.pack(pcall(f, ...))
            if r[1] then rec(table.unpack(r, 2, r.n)) else rec("ERR") end
        end
        local cases = {
            {"hello world", "o"}, {"hello world", "l+"}, {"hello world", "l*"}, {"hello world", "l-o"},
            {"hello", "(h)(e)"}, {"hello", "()ll()"}, {"  key = value  ", "^%s*(%w+)%s*=%s*(%w+)"},
            {"THE (quick) fox", "%((%a+)%)"}, {"f(a(b)c)d", "%b()"}, {"f(a(b c", "%b()"}, {"THE (quick) fox", "%f[%a]%a+"},
            {"abc", "[a-b]+"}, {"a]b", "[]]"}, {"a-b", "[a%-]+"}, {"a-b", "[%a-]+"}, {"x=1, y=22", "(%w+)=(%d+)"},
            {"aaa", "a-b"}, {"aaab", "a-b"}, {"abab", "(ab)%1"}, {"abba", "(a)(b)%2%1"}, {"hello", ""}, {"", ""},
            {"", "x*"}, {"hello", "$"}, {"hello", "o$"}, {"hel$lo", "l$l"}, {"hello", "^h"}, {"hello", "^e"},
            {"hello", "^"}, {"a.b", "."}, {"a.b", "%."}, {"[test]", "[%[%]]"}, {"x1", "[^%a]"}, {"caf\195\169", "%a+"},
            {"caf\195\169", "[\128-\255]+"}, {"tab\there", "%s"}, {"\v", "%s"}, {"\0a\0", "%z"}, {"\0a\0", "\0"},
            {"abc", "%"}, {"abc", "[a"}, {"abc", "[^"}, {"abc", "(a"}, {"abc", "a)"}, {"abc", "%1"}, {"abc", "(a)%2"},
            {"abc", "%f"}, {"abc", "%fa"}, {"abc", "%b"}, {"abc", "%ba"}, {"a,b,,c", "([^,]*)"}, {"one two  three", "%S+"},
            {"2024-12-10", "(%d+)-(%d+)-(%d+)"}, {"ABCdef", "%u+"}, {"ABCdef", "%U+"}, {"x = 0x1F;", "0x(%x+)"},
            {"a+b", "a+b"}, {"a+b", "a%+b"}, {"((()))", "%b()"}, {"hello", "(l)(l)"}, {"hello", "()"}, {"hello", "(()l)"},
            {"aaa", "a?a?a?aaa"}, {"ab", "a?b?c?"}, {"key: value", "^(%w+):%s*(.-)%s*$"}, {"x", "[]"}, {"x", "[^]x]"},
            {"]", "[]]"}, {"a^b", "%^"}, {"a^b", "a^b"}, {"punct!?", "%p+"}, {"ctrl\1\2", "%c+"}, {"g r", "%g+"},
        }
        for _, c in ipairs(cases) do
            local s, p = c[1], c[2]
            out[#out + 1] = "case " .. string.format("%q %q", s, p)
            try(string.find, s, p); try(string.find, s, p, 2); try(string.find, s, p, -2); try(string.find, s, p, 0)
            try(string.find, s, p, 1, true); try(string.find, s, p, 100); try(string.find, s, p, #s + 1)
            try(string.match, s, p); try(string.match, s, p, 3); try(string.match, s, p, -1)
            local ok, it = pcall(string.gmatch, s, p)
            if ok then
                local n = 0
                local ok2 = pcall(function()
                    for a, b, c3 in it do n = n + 1; rec(a, b, c3); if n > 30 then break end end
                end)
                if not ok2 then rec("ERR") end
            else rec("ERR") end
            local ok3, it2 = pcall(string.gmatch, s, p, 3)
            if ok3 then local ok4 = pcall(function() for a in it2 do rec(a) end end) if not ok4 then rec("ERR") end else rec("ERR") end
            try(string.gsub, s, p, "<%0>"); try(string.gsub, s, p, "%1"); try(string.gsub, s, p, "[%2]")
            try(string.gsub, s, p, {hello = "HI", l = "L", o = false, a = 7})
            try(string.gsub, s, p, function(a, b) if a == "l" then return nil end return a and (tostring(a) .. "|" .. tostring(b)) end)
            try(string.gsub, s, p, function() return {} end)
            try(string.gsub, s, p, "x", 1); try(string.gsub, s, p, "x", 0); try(string.gsub, s, p, "x", -1)
            try(string.gsub, s, p, "%%"); try(string.gsub, s, p, "%"); try(string.gsub, s, p, "%z"); try(string.gsub, s, p, 5.5)
        end
        rec(("abc"):find("b")) rec(("a1b2"):gsub("%d", "#")) rec(("k=v"):match("(%w)=(%w)"))
        rec(string.find(123, 2)) rec(string.gsub("abc", "b", 5)) rec(string.find("a.b", ".", 1, 1))
        try(string.find, {}, "a"); try(string.find, "a", nil); try(string.gsub, "a", "a", true); try(string.find, "a", "a", "x")
        rec(string.find("abc", "b", "2")) rec(string.find("abc", "b", 2.0))
        return table.concat(out, "\n")
    "##;

    #[test]
    fn patterns_behave_as_lua_does() {
        // the texts hold bytes that are not UTF-8 (cut letters): compared as they are, shown lossily
        let run = |l: &Lua| String::from_utf8_lossy(&l.load(CASES).eval::<LuaString>().unwrap().as_bytes()).into_owned();
        let theirs = run(&lua());
        let ours_lua = lua();
        install(&ours_lua, || false).unwrap();
        let ours = run(&ours_lua);
        let mut case = "";
        for (a, b) in theirs.lines().zip(ours.lines()) {
            if a.starts_with("case ") {
                case = a;
            }
            assert_eq!(a, b, "differs from Lua's in {case}");
        }
        assert_eq!(theirs.lines().count(), ours.lines().count());
        assert!(theirs.lines().count() > 1000, "the cases ran");
    }

    #[test]
    fn a_heavy_pattern_stops_when_asked() {
        let lua = lua();
        let stop = Arc::new(AtomicBool::new(false));
        let s = stop.clone();
        install(&lua, move || s.load(Ordering::Relaxed)).unwrap();
        let s = stop.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(200));
            s.store(true, Ordering::Relaxed);
        });
        // about n^4 steps for n = 20000: hours in Lua's own string.find
        let started = std::time::Instant::now();
        let err = lua.load(r#"return string.find(string.rep("a", 20000), ".-.-.-.-b")"#).exec().unwrap_err();
        assert!(err.to_string().contains(crate::pult::stopped_text()), "{err}");
        assert!(started.elapsed() < std::time::Duration::from_secs(3), "stopped at once");
    }
}
