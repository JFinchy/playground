defmodule TechstoreWeb.Router do
  use TechstoreWeb, :router

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_session
    plug :fetch_live_flash
    plug :put_root_layout, html: {TechstoreWeb.Layouts, :root}
    plug :protect_from_forgery
    # The side-by-side compare page (apps/web-compare, :4006) embeds this app in
    # an iframe. Browsers apply frame-ancestors instead of the default
    # x-frame-options: SAMEORIGIN, which would block a different port.
    plug :put_secure_browser_headers, %{
      "content-security-policy" =>
        "frame-ancestors 'self' http://localhost:4006 http://127.0.0.1:4006"
    }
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
