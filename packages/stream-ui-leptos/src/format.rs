//! The contract's text formats, printing the characters the TypeScript renderers print.

use crate::{schema::Cell, store::Status};

/// `String(number)` in JavaScript.
pub fn format_number(number: f64) -> String {
    if number == 0.0 {
        return "0".into();
    }
    if !number.is_finite() {
        return if number.is_nan() {
            "NaN"
        } else if number > 0.0 {
            "Infinity"
        } else {
            "-Infinity"
        }
        .into();
    }
    // The fewest digits that read back as `number`. When two such are equally near, JavaScript
    // takes the even one, which rounding to that many digits does and Rust's shortest does not.
    let shortest = format!("{:e}", number.abs());
    let precision = shortest.find('e').expect("exponent").saturating_sub(2);
    let rounded = format!("{:.precision$e}", number.abs());
    let scientific = if rounded.parse() == Ok(number.abs()) {
        rounded
    } else {
        shortest
    };

    let (mantissa, exponent) = scientific.split_once('e').expect("exponent");
    let digits = mantissa.replace('.', "");
    let digits = digits.trim_end_matches('0');
    let (count, point) = (digits.len() as i32, exponent.parse::<i32>().expect("exponent") + 1);
    let zeros = |n: i32| "0".repeat(n as usize);
    let text = if count <= point && point <= 21 {
        format!("{digits}{}", zeros(point - count))
    } else if 0 < point && point <= 21 {
        format!("{}.{}", &digits[..point as usize], &digits[point as usize..])
    } else if -6 < point && point <= 0 {
        format!("0.{}{digits}", zeros(-point))
    } else {
        let (first, rest) = digits.split_at(1);
        let dot = if rest.is_empty() { "" } else { "." };
        format!("{first}{dot}{rest}e{:+}", point - 1)
    };
    if number < 0.0 {
        format!("-{text}")
    } else {
        text
    }
}

pub fn format_cell(cell: &Cell) -> String {
    match cell {
        Cell::Null => String::new(),
        Cell::Bool(flag) => if *flag { "Yes" } else { "No" }.into(),
        Cell::Number(number) => format_number(*number),
        Cell::Text(text) => text.to_string(),
    }
}

/// `price.toFixed(2)`.
fn fixed2(price: f64) -> String {
    if price.abs() >= 1e21 {
        return format_number(price);
    }
    // Rust rounds an exact half to even, `toFixed` away from zero. Only odd eighths are exact
    // halves at the third decimal.
    let eighths = price.abs() * 8.0;
    if eighths.fract() == 0.0 && eighths % 2.0 == 1.0 {
        let cents = (eighths as u128 * 25).div_ceil(2);
        let sign = if price < 0.0 { "-" } else { "" };
        return format!("{sign}{}.{:02}", cents / 100, cents % 100);
    }
    // `-0` has no sign in JavaScript.
    format!("{:.2}", price + 0.0)
}

pub fn format_price(price: f64, currency: &str) -> String {
    let price_text = fixed2(price);
    if currency == "USD" {
        format!("${price_text}")
    } else {
        format!("{currency} {price_text}")
    }
}

/// What to tell the reader about a screen that will not finish, or `""`.
pub fn format_status(status: Status) -> &'static str {
    match status {
        Status::Failed => "This screen could not be completed.",
        Status::Cancelled => "This screen was cancelled.",
        Status::Truncated => "This screen was cut off before it finished.",
        Status::Streaming | Status::Done => "",
    }
}
