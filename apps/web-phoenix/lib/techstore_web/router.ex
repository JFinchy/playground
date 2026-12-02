defmodule TechstoreWeb.Router do
  use TechstoreWeb, :router

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_session
    plug :fetch_live_flash
    plug :put_root_layout, html: {TechstoreWeb.Layouts, :root}
    plug :protect_from_forgery
    plug :put_secure_browser_headers
  end

  pipeline :api do
    plug :accepts, ["json"]
  end

  scope "/", TechstoreWeb do
    pipe_through :browser

    live "/", ShopLive
    live "/product/:id", ProductLive
    live "/lab", LabLive
  end
end
