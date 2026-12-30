defmodule StreamUiPhoenix.MixProject do
  use Mix.Project

  def project do
    [
      app: :stream_ui_phoenix,
      version: "0.1.0",
      elixir: "~> 1.15",
      elixirc_paths: elixirc_paths(Mix.env()),
      deps: deps()
    ]
  end

  def application do
    [extra_applications: [:logger]]
  end

  # The harness is for this repository only: a host that depends on this package gets `lib`.
  defp elixirc_paths(:dev), do: ["lib", "harness"]
  defp elixirc_paths(:test), do: ["lib", "harness", "test_support"]
  defp elixirc_paths(_), do: ["lib"]

  # The same versions as apps/web-phoenix.
  defp deps do
    [
      {:phoenix, "~> 1.8.8"},
      {:phoenix_html, "~> 4.1"},
      {:phoenix_live_view, "~> 1.2.0"},
      {:jason, "~> 1.2", only: [:dev, :test]},
      {:bandit, "~> 1.5", only: [:dev, :test]}
    ]
  end
end
