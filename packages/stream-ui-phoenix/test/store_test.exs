# What the fixtures and the TypeScript comparison cannot show: things only Elixir can get wrong.
defmodule StreamUiPhoenix.StoreTest do
  use ExUnit.Case, async: true
  alias StreamUiPhoenix.TestSupport

  defp push(ui, text), do: elem(StreamUiPhoenix.push(ui, text), 0)
  defp wire(ops), do: Enum.map_join(ops, &(Jason.encode!(&1) <> "\n"))
  defp add(id, type, extra \\ %{}), do: Map.merge(%{op: "add", id: id, type: type}, extra)

  test "a chunk may end anywhere, even inside a code point" do
    text = "\uFEFF" <> wire([add("a", "text", %{props: %{text: "Ünï 😀"}}), add("b", "list")])

    for at <- 0..byte_size(text) do
      <<head::binary-size(^at), tail::binary>> = text
      ui = StreamUiPhoenix.new() |> push(head) |> push(tail)
      assert [%{props: %{text: "Ünï 😀"}}, %{id: "b"}] = ui.root.children, "split at byte #{at}"
      assert StreamUiPhoenix.snapshot(ui).diagnostics == []
    end
  end

  test "bytes that are not UTF-8 are replaced, never stored" do
    ui =
      StreamUiPhoenix.new()
      |> push(
        ~s({"op":"add","id":"a","type":"text","props":{"text":"x) <> <<0xFF, 0xC3>> <> ~s("}}\n)
      )
      |> push(<<0x80, "\n">>)

    assert [%{props: %{text: text}}] = ui.root.children
    assert String.valid?(text)
    assert text =~ "\uFFFD"
    assert [%{line: 2, code: "invalid-json"}] = StreamUiPhoenix.snapshot(ui).diagnostics
  end

  test "an unchanged subtree is the very same term, which is what makes change tracking cheap" do
    ui =
      push(
        StreamUiPhoenix.new(),
        wire([
          add("box", "layout"),
          add("in", "text", %{parent: "box"}),
          add("other", "layout"),
          add("t", "text", %{parent: "other"})
        ])
      )

    before = StreamUiPhoenix.get_node(ui, "box")
    after_ = push(ui, wire([%{op: "set", id: "t", props: %{text: "new"}}]))
    assert :erts_debug.same(before, StreamUiPhoenix.get_node(after_, "box"))
    refute StreamUiPhoenix.get_node(ui, "other") == StreamUiPhoenix.get_node(after_, "other")
  end

  test "a line that changes nothing is no new revision" do
    ui = push(StreamUiPhoenix.new(), wire([add("l", "list")]))

    {same, update} = StreamUiPhoenix.push(ui, wire([%{op: "set", id: "l", props: %{items: nil}}]))
    assert %{revision: 1, added: [], updated: [], removed: []} = update
    assert same.root == ui.root
  end

  test "1e999 is a number that no prop takes, not a broken line" do
    ui =
      push(
        StreamUiPhoenix.new(),
        ~s({"op":"add","id":"s","type":"slider","props":{"max":1e999,"min":-1e999,"step":1e-999,"value":#{String.duplicate("9", 400)}}}\n)
      )

    assert [%{props: %{min: 0, max: 100, step: 1, value: 0}}] = ui.root.children
    assert length(StreamUiPhoenix.snapshot(ui).diagnostics) == 4
  end

  test "numbers print as JavaScript prints them" do
    for {number, cell, price} <- [
          {3, "3", "$3.00"},
          {0.1, "0.1", "$0.10"},
          {1.0e21, "1e+21", "$1e+21"},
          {1.0e-7, "1e-7", "$0.00"},
          {1.5e-6, "0.0000015", "$0.00"},
          {1.005, "1.005", "$1.00"},
          {0.125, "0.125", "$0.13"},
          {-0.001, "-0.001", "$-0.00"},
          {1.0e20, "100000000000000000000", "$100000000000000000000.00"},
          {5.0e-324, "5e-324", "$0.00"}
        ] do
      assert StreamUiPhoenix.Format.cell(number) == cell
      assert StreamUiPhoenix.Format.price(number, "USD") == price
    end
  end

  test "a client's event is checked like any other input" do
    ui =
      push(
        StreamUiPhoenix.new(),
        wire([
          add("s", "slider", %{props: %{max: 10}}),
          add("p", "select", %{props: %{options: ["a\r\nb", "c"]}}),
          add("b", "button", %{props: %{action: "go"}})
        ])
      )

    {ui, %{value: 10}} =
      StreamUiPhoenix.handle_event(ui, "sui:change", %{"id" => "s", "value" => "99"})

    for bad <- [
          %{"id" => "s", "value" => "ten"},
          %{"id" => "s"},
          %{"id" => 1, "value" => "2"},
          %{}
        ] do
      assert {^ui, nil} = StreamUiPhoenix.handle_event(ui, "sui:change", bad)
    end

    # A browser rewrites line ends in the value of an option it was sent.
    {ui, %{value: "a\r\nb"}} =
      StreamUiPhoenix.handle_event(ui, "sui:change", %{"id" => "p", "value" => "a\nb"})

    assert {^ui, %{action: "go", values: %{"s" => 10, "p" => "a\r\nb"}}} =
             StreamUiPhoenix.handle_event(ui, "sui:press", %{"id" => "b"})

    assert {^ui, nil} = StreamUiPhoenix.handle_event(ui, "sui:press", %{"id" => "ghost"})
  end

  test "a host's number that no double holds is ignored, as Infinity is" do
    ui = push(StreamUiPhoenix.new(), wire([add("s", "slider", %{props: %{value: 5}})]))
    {same, _, nil} = StreamUiPhoenix.set_value(ui, "s", Integer.pow(10, 400))
    assert [%{value: 5}] = same.root.children
  end

  test "the schema is the TypeScript one" do
    schema = TestSupport.fixture("schema.json")
    assert StreamUiPhoenix.Schema.limits().string == schema["limits"]["string"]

    assert Enum.sort(Enum.map(StreamUiPhoenix.Schema.types(), &Atom.to_string/1)) ==
             Enum.sort(Map.keys(schema["components"]))
  end

  test "a table is at most 50 columns wide" do
    many = Enum.map(0..59, &"c#{&1}")

    ui =
      StreamUiPhoenix.new()
      |> push(
        wire([
          add("t", "table", %{props: %{columns: many, rows: [many, []]}}),
          %{op: "append", id: "t", prop: "columns", value: many},
          %{op: "append", id: "t", prop: "rows", value: [many]}
        ])
      )

    assert [%{props: props}] = ui.root.children
    assert props.columns == Enum.take(many, 50)
    assert Enum.map(props.rows, &length/1) == [50, 0, 50]
    assert Enum.any?(StreamUiPhoenix.snapshot(ui).diagnostics, &(&1.code == "limit"))
  end
end
