defmodule StreamUiPhoenix.Harness.Router do
  use Phoenix.Router
  import Phoenix.LiveView.Router

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_session
    plug :protect_from_forgery
    plug :put_secure_browser_headers
  end

  scope "/", StreamUiPhoenix.Harness do
    pipe_through :browser

    live_session :lab, root_layout: {StreamUiPhoenix.Harness.Layouts, :root} do
      live "/", LabLive
    end

    get "/blank", BlankController, :show
  end
end
