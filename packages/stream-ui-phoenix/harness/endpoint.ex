defmodule StreamUiPhoenix.Harness.Endpoint do
  use Phoenix.Endpoint, otp_app: :stream_ui_phoenix

  @session [
    store: :cookie,
    key: "_stream_ui_harness",
    signing_salt: "stream-ui",
    same_site: "Lax"
  ]

  # The hostile-input tests push lines of a few hundred thousand characters.
  socket "/live", Phoenix.LiveView.Socket, websocket: [connect_info: [session: @session]]

  # Phoenix and LiveView ship their client code built, so the harness needs no bundler.
  plug Plug.Static, at: "/vendor/phoenix", from: {:phoenix, "priv/static"}
  plug Plug.Static, at: "/vendor/live_view", from: {:phoenix_live_view, "priv/static"}
  plug Plug.Static, at: "/assets", from: {:stream_ui_phoenix, "priv/static"}

  # The stylesheet every DOM renderer of a stream UI shares.
  plug Plug.Static,
    at: "/shared",
    from: Path.expand("../../stream-ui", __DIR__),
    only: ~w(styles.css)

  plug Plug.Session, @session
  plug StreamUiPhoenix.Harness.Router
end
