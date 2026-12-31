# What the server renders. How it behaves in a browser is `browser/`.
defmodule StreamUiPhoenix.ComponentsTest do
  use ExUnit.Case, async: true
  import Phoenix.LiveViewTest, only: [render_component: 2]

  defp render(ops, id \\ "s") do
    wire = Enum.map_join(ops, &(Jason.encode!(&1) <> "\n"))
    {ui, _} = StreamUiPhoenix.push(StreamUiPhoenix.new(), wire)
    render_component(&StreamUiPhoenix.Components.screen/1, ui: ui, id: id)
  end

  defp add(id, type, props), do: %{op: "add", id: id, type: type, props: props}

  test "every string is text" do
    html =
      render([
        add("a", "text", %{text: "<script>alert(1)</script>"}),
        add("b", "button", %{label: "\"><img onerror=x>", action: "javascript:alert(1)"}),
        add("c", "layout", %{title: "<b>bold</b>"}),
        add("d", "select", %{options: ["\"><script>x</script>"], placeholder: "<i>"})
      ])

    refute html =~ ~r/<(script|img|b|i)[ >]/
    assert html =~ "&lt;script&gt;alert(1)&lt;/script&gt;"
    refute html =~ "javascript:"
  end

  test "ids are the screen's own, so that two mounts never share one" do
    ops = [add("a", "slider", %{}), add("a-control", "text", %{})]
    one = Regex.scan(~r/ id="([^"]*)"/, render(ops, "one"), capture: :all_but_first)
    two = Regex.scan(~r/ id="([^"]*)"/, render(ops, "two"), capture: :all_but_first)

    assert one == Enum.uniq(one)
    assert one -- two == one
  end
end
