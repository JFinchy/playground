defmodule StreamUiPhoenix.Harness.Router do
  use Phoenix.Router
  import Phoenix.LiveView.Router

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_session
    plug :protect_from_forgery
    # Phoenix's own policy lets no other port frame the page. The harness listens on loopback
    # only, and apps/gen-ui-lab shows it from another port of the same machine.
    plug :put_secure_browser_headers, %{
      "content-security-policy" =>
        "base-uri 'self'; frame-ancestors 'self' http://127.0.0.1:* http://localhost:*"
    }
  end

  scope "/", StreamUiPhoenix.Harness do
    pipe_through :browser

    live_session :lab, root_layout: {StreamUiPhoenix.Harness.Layouts, :root} do
      live "/", LabLive
    end

    get "/blank", BlankController, :show
  end
end
