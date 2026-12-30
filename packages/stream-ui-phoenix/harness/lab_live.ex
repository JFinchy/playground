defmodule StreamUiPhoenix.Harness.LabLive do
  @moduledoc """
  One screen, fed by a recording or by `window.lab`.

  `?fixture=product-advisor|sales-dashboard|messy|stress-catalog`, `?speed=0.25|0.5|1|2|4|max`,
  `?autoplay=0` (deliver nothing), `?mount=0` (no renderer), `?component=1` (also a second screen
  held by a LiveComponent).
  """
  use Phoenix.LiveView
  alias StreamUiPhoenix.Components

  @fixtures Path.expand("../../stream-ui/fixtures", __DIR__)
  @recordings ~w(product-advisor sales-dashboard messy stress-catalog)
  @speeds ~w(0.25 0.5 1 2 4 max)
  @statuses %{
    "done" => :done,
    "failed" => :failed,
    "cancelled" => :cancelled,
    "truncated" => :truncated
  }

  def mount(params, _session, socket) do
    socket =
      assign(socket,
        fixture: one_of(params["fixture"], @recordings),
        speed: one_of(params["speed"], @speeds, "1"),
        mounts: if(params["mount"] == "0", do: [], else: ["stage"]),
        component: params["component"] == "1",
        heard: [],
        action: "",
        play: 0,
        fed: 0,
        chunks: [],
        ui: StreamUiPhoenix.new()
      )

    socket =
      if connected?(socket) and params["autoplay"] != "0", do: play(socket), else: socket

    {:ok, socket}
  end

  defp one_of(value, offered, default \\ nil) do
    if value in offered, do: value, else: default || hd(offered)
  end

  def render(assigns) do
    ~H"""
    <header class="lab-bar" id="lab-bar" phx-hook="Lab">
      <h1>Phoenix stream UI</h1>
      <form id="controls" phx-change="controls">
        <label>
          Recording
          <select name="fixture">
            <option :for={name <- recordings()} value={name} selected={name == @fixture}>
              {name}
            </option>
          </select>
        </label>
        <label>
          Speed
          <select name="speed">
            <option :for={speed <- speeds()} value={speed} selected={speed == @speed}>
              {if speed == "max", do: speed, else: speed <> "×"}
            </option>
          </select>
        </label>
      </form>
      <button type="button" phx-click="replay">Replay</button>
      <p id="status">
        {@ui.status} · {@fed}/{length(@chunks)} chunks · {length(@ui.diagnostics)} diagnostics
      </p>
      <p id="action" role="status">{@action}</p>
    </header>
    <main id="stage">
      <Components.screen :if={"stage" in @mounts} ui={@ui} id="stage-screen" />
    </main>
    <.live_component :if={@component} module={StreamUiPhoenix.Harness.Holder} id="holder" />
    <div id="second">
      <Components.screen :if={"second" in @mounts} ui={@ui} id="second-screen" />
    </div>
    """
  end

  defp recordings, do: @recordings
  defp speeds, do: @speeds

  def handle_event("controls", params, socket) do
    socket =
      assign(socket,
        fixture: one_of(params["fixture"], @recordings),
        speed: one_of(params["speed"], @speeds, "1")
      )

    {:noreply, play(socket)}
  end

  def handle_event("replay", _, socket), do: {:noreply, play(socket)}

  def handle_event("sui:" <> _ = event, params, socket) do
    {ui, interaction} = StreamUiPhoenix.handle_event(socket.assigns.ui, event, params)
    {:noreply, socket |> assign(:ui, ui) |> hear(interaction)}
  end

  def handle_event("lab:" <> call, params, socket) do
    {socket, result} = lab(call, params, socket)
    {:reply, %{result: result}, socket}
  end

  defp lab("push", %{"text" => text}, socket),
    do: update_ui(socket, &StreamUiPhoenix.push(&1, text))

  defp lab("end", %{"status" => status}, socket),
    do: update_ui(socket, &StreamUiPhoenix.finish(&1, Map.fetch!(@statuses, status)))

  defp lab("reopen", _, socket), do: update_ui(socket, &StreamUiPhoenix.reopen/1)

  defp lab("setValue", %{"id" => id, "value" => value}, socket) do
    {ui, update, interaction} = StreamUiPhoenix.set_value(socket.assigns.ui, id, value)
    {socket |> assign(:ui, ui) |> hear(interaction), update}
  end

  defp lab("press", %{"id" => id}, socket) do
    interaction = StreamUiPhoenix.press(socket.assigns.ui, id)
    {hear(socket, interaction), interaction}
  end

  defp lab("snapshot", _, socket),
    do: {socket, plain(StreamUiPhoenix.snapshot(socket.assigns.ui))}

  defp lab("heard", _, socket), do: {socket, Enum.reverse(socket.assigns.heard)}

  defp lab("mount", %{"where" => where}, socket),
    do: {update(socket, :mounts, &Enum.uniq([where | &1])), nil}

  defp lab("unmount", %{"where" => where}, socket),
    do: {update(socket, :mounts, &List.delete(&1, where)), nil}

  defp update_ui(socket, call) do
    {ui, update} = call.(socket.assigns.ui)
    {assign(socket, :ui, ui), update}
  end

  # The store's nodes as JSON can hold them.
  defp plain(%StreamUiPhoenix.Node{value: value} = node) do
    base = node |> Map.from_struct() |> Map.delete(:value)
    plain(if value == nil, do: base, else: Map.put(base, :value, value))
  end

  defp plain(%{} = map), do: Map.new(map, fn {key, value} -> {key, plain(value)} end)
  defp plain(list) when is_list(list), do: Enum.map(list, &plain/1)
  defp plain(value), do: value

  defp hear(socket, nil), do: socket

  defp hear(socket, interaction) do
    action =
      case interaction do
        %{type: :action, action: action, nodeId: id} -> "Action: #{action} from #{id}"
        _ -> socket.assigns.action
      end

    socket |> update(:heard, &[interaction | &1]) |> assign(:action, action)
  end

  # One chunk per message, so that each is a patch of its own, as from a real stream.
  defp play(socket) do
    recording =
      @fixtures
      |> Path.join(socket.assigns.fixture <> ".json")
      |> File.read!()
      |> Jason.decode!()

    play = socket.assigns.play + 1

    socket =
      assign(socket,
        play: play,
        fed: 0,
        chunks: recording["chunks"],
        heard: [],
        action: "",
        ui: StreamUiPhoenix.new(),
        started: System.monotonic_time(:millisecond)
      )

    schedule(socket, recording["chunks"])
    socket
  end

  # Due times are measured from the start, so late timers do not push later chunks back.
  defp schedule(socket, [%{"at" => at} | _] = rest) do
    message = {:chunk, socket.assigns.play, rest}

    case socket.assigns.speed do
      "max" ->
        send(self(), message)

      speed ->
        {speed, ""} = Float.parse(speed)

        due = socket.assigns.started + round(at / speed)

        Process.send_after(self(), message, max(due, System.monotonic_time(:millisecond)),
          abs: true
        )
    end
  end

  def handle_info({:chunk, play, [chunk | rest]}, %{assigns: %{play: play}} = socket) do
    {ui, _} = StreamUiPhoenix.push(socket.assigns.ui, chunk["data"])
    socket = assign(socket, ui: ui, fed: socket.assigns.fed + 1)

    socket =
      if rest == [] do
        {ui, _} = StreamUiPhoenix.finish(ui)
        assign(socket, :ui, ui)
      else
        schedule(socket, rest)
        socket
      end

    {:noreply, socket}
  end

  # A chunk of a replay that was replaced.
  def handle_info({:chunk, _, _}, socket), do: {:noreply, socket}
end
