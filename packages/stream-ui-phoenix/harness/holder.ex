defmodule StreamUiPhoenix.Harness.Holder do
  @moduledoc "A LiveComponent that holds a store of its own, for `?component=1`."
  use Phoenix.LiveComponent
  alias StreamUiPhoenix.Components

  @wire """
  {"op":"add","id":"s","type":"slider","props":{"label":"Level"}}
  {"op":"add","id":"b","type":"button","props":{"label":"Go","action":"go"}}
  """

  def mount(socket) do
    {ui, _} = StreamUiPhoenix.push(StreamUiPhoenix.new(), @wire)
    {:ok, assign(socket, ui: ui, last: "")}
  end

  def render(assigns) do
    ~H"""
    <div id={@id}>
      <output>{@last}</output>
      <Components.screen ui={@ui} id={@id <> "-screen"} target={@myself} />
    </div>
    """
  end

  def handle_event(event, params, socket) do
    {ui, interaction} = StreamUiPhoenix.handle_event(socket.assigns.ui, event, params)

    last =
      case interaction do
        %{type: :change, nodeId: id, value: value} -> "change #{id} #{value}"
        %{type: :action, nodeId: id, values: values} -> "action #{id} #{values["s"]}"
        nil -> socket.assigns.last
      end

    {:noreply, assign(socket, ui: ui, last: last)}
  end
end
