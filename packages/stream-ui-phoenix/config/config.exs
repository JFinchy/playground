import Config

# Only the harness reads this. A host application configures its own endpoint.
config :phoenix, :json_library, Jason
config :logger, level: :warning
