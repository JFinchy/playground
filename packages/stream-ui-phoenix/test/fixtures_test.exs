# The recordings and scenarios of `@techstore/stream-ui`, held to `fixtures/expected`.
defmodule StreamUiPhoenix.FixturesTest do
  use ExUnit.Case, async: true
  alias StreamUiPhoenix.TestSupport

  for name <- ~w(product-advisor sales-dashboard messy) do
    test "recording #{name}" do
      chunks = TestSupport.fixture("#{unquote(name)}.json")["chunks"]

      ui =
        Enum.reduce(chunks, StreamUiPhoenix.new(), fn %{"data" => data}, ui ->
          elem(StreamUiPhoenix.push(ui, data), 0)
        end)

      {ui, _} = StreamUiPhoenix.finish(ui)

      assert TestSupport.view(ui) == TestSupport.fixture("expected/#{unquote(name)}.json")
    end
  end

  test "stress-catalog is read without a diagnostic" do
    chunks = TestSupport.fixture("stress-catalog.json")["chunks"]
    {ui, _} = StreamUiPhoenix.push(StreamUiPhoenix.new(), Enum.map_join(chunks, & &1["data"]))
    {ui, _} = StreamUiPhoenix.finish(ui)
    assert %{status: :done, diagnostics: []} = StreamUiPhoenix.snapshot(ui)
  end

  test "every scenario" do
    expected = TestSupport.fixture("expected/scenarios.json")

    for %{"name" => name, "steps" => steps} <- TestSupport.fixture("scenarios.json")["scenarios"] do
      {ui, _log, heard} = TestSupport.run(steps)
      got = Map.put(TestSupport.view(ui), "interactions", TestSupport.plain(heard))
      assert got == expected[name], name
    end
  end
end
