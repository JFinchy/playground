# Shared by the tests and by `replay.exs`: fixtures, and the store's data as the wire names it.
defmodule StreamUiPhoenix.TestSupport do
  @fixtures Path.expand("../../stream-ui/fixtures", __DIR__)

  def fixture(path), do: @fixtures |> Path.join(path) |> File.read!() |> Jason.decode!()

  @doc "Make the calls of a scenario on a new store: `{store, what each returned, what the host heard}`."
  def run(steps) do
    {ui, log, heard} =
      Enum.reduce(steps, {StreamUiPhoenix.new(), [], []}, fn step, {ui, log, heard} ->
        case step do
          %{"push" => text} ->
            update(StreamUiPhoenix.push(ui, text), log, heard)

          %{"end" => status} ->
            update(StreamUiPhoenix.finish(ui, status_of(status)), log, heard)

          %{"reopen" => true} ->
            update(StreamUiPhoenix.reopen(ui), log, heard)

          %{"setValue" => [id, value]} ->
            changed(StreamUiPhoenix.set_value(ui, id, value), log, heard)

          %{"press" => id} ->
            pressed(ui, StreamUiPhoenix.press(ui, id), log, heard)
        end
      end)

    {ui, Enum.reverse(log), Enum.reverse(heard)}
  end

  defp update({ui, update}, log, heard), do: {ui, [update | log], heard}
  defp changed({ui, update, nil}, log, heard), do: {ui, [update | log], heard}

  defp changed({ui, update, interaction}, log, heard),
    do: {ui, [update | log], [interaction | heard]}

  defp pressed(ui, nil, log, heard), do: {ui, [nil | log], heard}
  defp pressed(ui, interaction, log, heard), do: {ui, [interaction | log], [interaction | heard]}

  defp status_of("done"), do: :done
  defp status_of("failed"), do: :failed
  defp status_of("cancelled"), do: :cancelled
  defp status_of("truncated"), do: :truncated

  @doc "Data as `JSON.parse` of the TypeScript store's would give it: string keys, no structs."
  def plain(%StreamUiPhoenix.Node{value: value} = node) do
    base = node |> Map.from_struct() |> Map.delete(:value)
    plain(if value == nil, do: base, else: Map.put(base, :value, value))
  end

  def plain(map) when is_map(map), do: Map.new(map, fn {k, v} -> {to_string(k), plain(v)} end)
  def plain(list) when is_list(list), do: Enum.map(list, &plain/1)
  def plain(value) when is_boolean(value) or is_nil(value), do: value
  def plain(atom) when is_atom(atom), do: Atom.to_string(atom)
  def plain(value), do: value

  @doc "What `fixtures/expected` compares: status, screen id, tree and diagnostics as pairs."
  def view(ui) do
    snapshot = StreamUiPhoenix.snapshot(ui)

    %{
      "status" => Atom.to_string(snapshot.status),
      "screenId" => snapshot.screenId,
      "root" => plain(snapshot.root),
      "diagnostics" => snapshot.diagnostics |> Enum.map(&[&1.line, &1.code]) |> Enum.sort()
    }
  end
end
