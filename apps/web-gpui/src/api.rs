//! The REST API (`apps/api-rest`), fetched through GPUI's own HTTP client. On the
//! web target that is `FetchHttpClient`, i.e. the browser's `fetch`.

use std::sync::Arc;

use anyhow::{Context as _, bail};
use futures::AsyncReadExt as _;
use gpui::http_client::{AsyncBody, HttpClient};
use serde::{Deserialize, Serialize};

pub const API: &str = "http://localhost:3001";

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct Product {
    pub id: String,
    pub name: String,
    pub description: String,
    pub price: f64,
    pub image: String,
    pub stock: i64,
}

async fn get(client: Arc<dyn HttpClient>, url: String) -> anyhow::Result<Option<Vec<u8>>> {
    let mut response = client
        .get(&url, AsyncBody::empty(), true)
        .await
        .with_context(|| format!("GET {url}"))?;
    if response.status().as_u16() == 404 {
        return Ok(None);
    }
    if !response.status().is_success() {
        bail!("HTTP {} from {url}", response.status());
    }
    let mut body = Vec::new();
    response.body_mut().read_to_end(&mut body).await?;
    Ok(Some(body))
}

pub async fn products(client: Arc<dyn HttpClient>) -> anyhow::Result<Vec<Product>> {
    let body = get(client, format!("{API}/products"))
        .await?
        .context("no product list")?;
    Ok(serde_json::from_slice(&body)?)
}

pub async fn product(client: Arc<dyn HttpClient>, id: String) -> anyhow::Result<Option<Product>> {
    match get(client, format!("{API}/products/{}", urlencode(&id))).await? {
        Some(body) => Ok(Some(serde_json::from_slice(&body)?)),
        None => Ok(None),
    }
}

fn urlencode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// How JavaScript prints a number in a template string: `109`, `99.5`.
pub fn js_number(n: f64) -> String {
    if n.fract() == 0.0 && n.abs() < 1e15 {
        format!("{}", n as i64)
    } else {
        format!("{n}")
    }
}

/// `toFixed(2)`.
pub fn money(n: f64) -> String {
    format!("{n:.2}")
}
