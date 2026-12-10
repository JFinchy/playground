//! Products come from api-rest (:3001), the same source as every other frontend.
use crate::types::Product;
use gloo_net::http::Request;

const API: &str = "http://localhost:3001";

pub async fn get_products() -> Result<Vec<Product>, String> {
    let res = Request::get(&format!("{API}/products"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.ok() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.json::<Vec<Product>>().await.map_err(|e| e.to_string())
}

#[allow(dead_code)] // for the product detail route, not built yet
pub async fn get_product(id: String) -> Result<Product, String> {
    let res = Request::get(&format!("{API}/products/{id}"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.ok() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.json::<Product>().await.map_err(|e| e.to_string())
}
