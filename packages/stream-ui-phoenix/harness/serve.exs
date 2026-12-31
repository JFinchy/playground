# `PORT=3750 mix run harness/serve.exs`
port = String.to_integer(System.get_env("PORT", "3750"))

Application.put_env(:stream_ui_phoenix, StreamUiPhoenix.Harness.Endpoint,
  adapter: Bandit.PhoenixAdapter,
  url: [host: "127.0.0.1", port: port],
  http: [ip: {127, 0, 0, 1}, port: port],
  server: true,
  check_origin: false,
  # A throwaway: the harness signs nothing worth keeping, and listens on loopback only.
  secret_key_base: Base.encode64(:crypto.strong_rand_bytes(64)),
  live_view: [signing_salt: Base.encode64(:crypto.strong_rand_bytes(8))],
  render_errors: [formats: []]
)

{:ok, _} =
  Supervisor.start_link([StreamUiPhoenix.Harness.Endpoint], strategy: :one_for_one)

IO.puts("stream-ui-phoenix harness on http://127.0.0.1:#{port}")

# The supervisor lives only as long as the process that started it, so that process stays.
Process.sleep(:infinity)
