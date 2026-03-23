use crate::types::Product;
use gloo_timers::future::TimeoutFuture;

pub async fn get_products() -> Vec<Product> {
    // Simulate latency
    TimeoutFuture::new(500).await;

    vec![
        Product {
            id: "1".to_string(),
            name: "Laptop".to_string(),
            description: "High performance".to_string(),
            price: 999.0,
            image: "https://placehold.co/300x200".to_string(),
            stock: 10,
        },
        Product {
            id: "2".to_string(),
            name: "Phone".to_string(),
            description: "Smart and sleek".to_string(),
            price: 699.0,
            image: "https://placehold.co/300x200".to_string(),
            stock: 20,
        },
        Product {
            id: "3".to_string(),
            name: "Tablet".to_string(),
            description: "Portable power".to_string(),
            price: 499.0,
            image: "https://placehold.co/300x200".to_string(),
            stock: 15,
        },
    ]
}

pub async fn get_product(id: String) -> Option<Product> {
    TimeoutFuture::new(500).await;
    Some(Product {
        id: id.clone(),
        name: format!("Product {}", id),
        description: "This is a detailed description of the product. Leptos is fast!".to_string(),
        price: 99.99,
        image: "https://placehold.co/600x400".to_string(),
        stock: 10,
    })
}
