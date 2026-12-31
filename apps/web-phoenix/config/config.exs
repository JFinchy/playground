# This file is responsible for configuring your application
# and its dependencies with the aid of the Config module.
#
# This configuration file is loaded before any dependency and
# is restricted to this project.

# General application configuration
import Config

config :techstore,
  ecto_repos: [Techstore.Repo],
  generators: [timestamp_type: :utc_datetime]

# The database is Prisma's, and the other apps write to it. A journal mode is stored in the
# file, and ecto_sqlite3 sets WAL unless told otherwise, so the first Phoenix request would
# change how every app locks it. `nil` makes the driver leave the mode as it finds it.
# A read then waits for another app's commit, for as long as Prisma would (the driver: 2 s).
config :techstore, Techstore.Repo, journal_mode: nil, busy_timeout: 5_000

# Configure the endpoint
config :techstore, TechstoreWeb.Endpoint,
  url: [host: "localhost"],
  adapter: Bandit.PhoenixAdapter,
  render_errors: [
    formats: [html: TechstoreWeb.ErrorHTML, json: TechstoreWeb.ErrorJSON],
    layout: false
  ],
  pubsub_server: Techstore.PubSub,
  live_view: [signing_salt: "JNkNYI8k"]

# Configure LiveView
config :phoenix_live_view,
  # the attribute set on all root tags. Used for Phoenix.LiveView.ColocatedCSS.
  root_tag_attribute: "phx-r"

# Configure esbuild (the version is required)
config :esbuild,
  version: "0.25.4",
  techstore: [
    args:
      ~w(js/app.js js/webmcp.js --bundle --target=es2022 --outdir=../priv/static/assets/js --external:/fonts/* --external:/images/* --alias:@=.),
    cd: Path.expand("../assets", __DIR__),
    env: %{"NODE_PATH" => [Path.expand("../deps", __DIR__), Mix.Project.build_path()]}
  ]

# Configure tailwind (the version is required)
config :tailwind,
  version: "4.3.5",
  techstore: [
    args: ~w(
      --input=assets/css/app.css
      --output=priv/static/assets/css/app.css
    ),
    cd: Path.expand("..", __DIR__),
    env: %{"NODE_PATH" => [Path.expand("../deps", __DIR__), Mix.Project.build_path()]}
  ]

# Configure Elixir's Logger
config :logger, :default_formatter,
  format: "$time $metadata[$level] $message\n",
  metadata: [:request_id]

# Use Jason for JSON parsing in Phoenix
config :phoenix, :json_library, Jason

# Import environment specific config. This must remain at the bottom
# of this file so it overrides the configuration defined above.
import_config "#{config_env()}.exs"
