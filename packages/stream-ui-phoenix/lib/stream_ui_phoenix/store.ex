defmodule StreamUiPhoenix.Store do
  @moduledoc """
  The store of `@techstore/stream-ui` as a value: every call returns a new one, along with the
  update it made. In LiveView it lives in the process's assigns. There are no subscribers; what
  they would be told is what the call returns.

  `status`, `screenId`, `root` and `revision` may be read straight from the struct, which is
  what lets LiveView track them. The rest is private.
  """
  alias StreamUiPhoenix.{JSON, Lines, Node, Schema, Text}

  defstruct revision: 0,
            status: :streaming,
            screenId: "",
            root: %Node{id: "root", type: :root, props: %{}, children: []},
            entries: %{
              "root" => %{
                id: "root",
                type: :root,
                parent: nil,
                depth: 0,
                children: [],
                props: %{},
                chosen: nil
              }
            },
            # Built nodes by id. An id is absent when it, or something under it, has changed.
            nodes: %{},
            lines: %Lines{},
            line: 0,
            # A `screen` line was refused, so what follows it is ignored without complaint.
            refused: false,
            # Newest first.
            diagnostics: [],
            diagnostic_count: 0,
            # The ids changed since the last commit, each with when it was first noted.
            added: %{},
            updated: %{},
            removed: %{},
            clock: 0,
            # Status or diagnostics changed.
            dirty: false

  @type t :: %__MODULE__{}
  @type status :: :streaming | :done | :failed | :cancelled | :truncated
  @type update :: %{
          revision: non_neg_integer(),
          cause: :stream | :user,
          added: [String.t()],
          updated: [String.t()],
          removed: [String.t()]
        }
  @type interaction ::
          %{type: :change, screenId: String.t(), nodeId: String.t(), value: number() | String.t()}
          | %{
              type: :action,
              screenId: String.t(),
              nodeId: String.t(),
              action: String.t(),
              values: %{String.t() => number() | String.t()}
            }

  @ends [:done, :failed, :cancelled, :truncated]
  @limits Schema.limits()

  def new, do: %__MODULE__{}

  @doc "Feed the next piece of the stream, split anywhere."
  @spec push(t(), binary()) :: {t(), update()}
  def push(store, chunk) when not is_binary(chunk) or chunk == "", do: commit(store, :stream)

  def push(%{status: :streaming} = store, chunk) do
    {lines, complete} = Lines.push(store.lines, chunk)
    commit(read(%{store | lines: lines}, complete), :stream)
  end

  def push(%{refused: true} = store, _), do: commit(store, :stream)

  def push(store, _),
    do: commit(report(store, "closed", "input after end() is ignored"), :stream)

  @doc "The stream stopped. Only `:done` applies an unterminated last line."
  @spec finish(t(), status()) :: {t(), update()}
  def finish(store, how \\ :done)

  def finish(%{status: :streaming} = store, how) when how in @ends do
    # Half a line from a stream that did not finish is no mistake of the producer's.
    store =
      if how == :done do
        {lines, rest} = Lines.close(store.lines)
        read(%{store | lines: lines}, rest)
      else
        store
      end

    # The last line may itself have failed the screen.
    store = if store.refused, do: store, else: %{store | status: how}
    commit(%{store | dirty: true}, :stream)
  end

  def finish(store, how) when how in @ends, do: commit(store, :stream)

  @doc "Set an ended screen back to `:streaming`, to read a reply into it."
  @spec reopen(t()) :: {t(), update()}
  def reopen(%{status: :streaming} = store), do: commit(store, :stream)

  def reopen(store) do
    commit(
      %{store | status: :streaming, refused: false, lines: %Lines{}, dirty: true},
      :stream
    )
  end

  @doc """
  Record what the user chose in a slider or select: a finite number for the one, an option value
  or `""` for the other. Anything else is ignored. The interaction is returned when the value
  shown changes, and is what to send on.
  """
  @spec set_value(t(), String.t(), term()) :: {t(), update(), interaction() | nil}
  def set_value(store, id, value) do
    entry = store.entries[id]
    before = entry && value_of(entry)
    chosen = entry && choose(entry, value)

    {store, entry} =
      if chosen == nil do
        {store, entry}
      else
        entry = %{entry | chosen: chosen}
        {put_entry(store, entry), entry}
      end

    shown = entry && value_of(entry)

    if entry == nil or shown == before do
      {store, update} = commit(store, :user)
      {store, update, nil}
    else
      {store, update} = store |> touch(id) |> commit(:user)
      {store, update, %{type: :change, screenId: store.screenId, nodeId: id, value: shown}}
    end
  end

  @doc "The user pressed a button or a product's button. Nil if there is none to press."
  @spec press(t(), String.t()) :: interaction() | nil
  def press(store, id) do
    case store.entries[id] do
      %{type: :button, props: %{disabled: false, action: action}} ->
        action(store, id, action)

      %{type: :product, props: %{buttonLabel: label, action: action}} when label != "" ->
        action(store, id, action)

      _ ->
        nil
    end
  end

  @spec snapshot(t()) :: map()
  def snapshot(store) do
    %{
      revision: store.revision,
      status: store.status,
      screenId: store.screenId,
      root: store.root,
      diagnostics: Enum.reverse(store.diagnostics)
    }
  end

  @doc "The current node, or nil."
  def get_node(store, id), do: store.nodes[id]

  defp action(store, id, action) do
    %{
      type: :action,
      screenId: store.screenId,
      nodeId: id,
      action: action,
      values: values(store.root, []) |> Map.new()
    }
  end

  # Every slider and select.
  defp values(%Node{} = node, into) do
    into =
      if node.type in [:slider, :select], do: [{node.id, node.value} | into], else: into

    Enum.reduce(node.children, into, &values/2)
  end

  defp choose(%{type: :slider, props: props}, value) when is_number(value) do
    # An integer past the largest double is Infinity to a reader of the contract.
    number = JSON.normalize(value)
    if is_number(number), do: clamp(number, props.min, props.max)
  end

  defp choose(%{type: :select, props: props}, value) do
    if value == "" or offered?(props, value), do: value
  end

  defp choose(_, _), do: nil

  # The value a control shows: the user's choice if it is still possible, else the stream's.
  defp value_of(%{type: :slider, props: props, chosen: chosen}),
    do: clamp(chosen || props.value, props.min, props.max)

  defp value_of(%{type: :select, props: props, chosen: chosen}) do
    cond do
      chosen == "" or offered?(props, chosen) -> chosen
      offered?(props, props.value) -> props.value
      true -> ""
    end
  end

  defp value_of(_), do: nil

  defp offered?(%{options: options}, value),
    do: Enum.any?(options || [], &(&1.value === value))

  defp clamp(value, low, high), do: max(low, min(value, max(low, high)))

  # One complete line after another, until a refused `screen` line ends the reading.
  defp read(%{status: :streaming} = store, [line | rest]), do: read(take(store, line), rest)
  defp read(store, _), do: store

  defp take(store, line), do: store |> Map.update!(:line, &(&1 + 1)) |> run(line)

  defp run(store, nil), do: report(store, "limit", "line is too long")

  defp run(store, text) do
    if blank?(text) do
      store
    else
      case JSON.decode(text) do
        {:ok, {:object, _, op}} -> operation(store, op)
        {:ok, _} -> report(store, "not-an-object", "line is not a JSON object")
        :error -> report(store, "invalid-json", "line is not JSON")
      end
    end
  end

  defp blank?(<<c, rest::binary>>) when c in [?\s, ?\t, ?\r], do: blank?(rest)
  defp blank?(rest), do: rest == ""

  defp operation(store, %{"op" => "screen"} = op), do: screen(store, op)
  defp operation(store, %{"op" => "add"} = op), do: add(store, op)
  defp operation(store, %{"op" => "set"} = op), do: set(store, op)
  defp operation(store, %{"op" => "append"} = op), do: append(store, op)
  defp operation(store, %{"op" => "remove"} = op), do: remove(store, op)

  defp operation(store, op),
    do: report(store, "unknown-op", "unknown op #{quoted(op, "op")}")

  defp screen(store, op) do
    case op do
      %{"v" => v} when v != 1 -> refuse_version(store)
      %{"v" => _, "id" => id} -> name_screen(store, id)
      %{"v" => _} -> store
      _ -> refuse_version(store)
    end
  end

  defp refuse_version(store) do
    refuse(
      store,
      "unsupported-version",
      "this reader knows format version #{Schema.version()} only"
    )
  end

  defp name_screen(store, id) do
    cond do
      not id?(id) ->
        report(store, "invalid-id", ~s("screen" has a bad "id"))

      id == store.screenId ->
        store

      store.screenId != "" ->
        refuse(store, "screen-mismatch", ~s(this is screen "#{store.screenId}", not "#{id}"))

      true ->
        %{store | screenId: id, dirty: true}
    end
  end

  # A stream we must not draw from: keep what there is and stop reading.
  defp refuse(store, code, message),
    do: %{report(store, code, message) | status: :failed, refused: true, dirty: true}

  defp id?(id) when is_binary(id) and byte_size(id) in 1..64, do: id_chars?(id)
  defp id?(_), do: false

  defp id_chars?(<<c, rest::binary>>)
       when c in ?A..?Z or c in ?a..?z or c in ?0..?9 or c == ?_ or c == ?-,
       do: id_chars?(rest)

  defp id_chars?(rest), do: rest == ""

  defp add(store, op) do
    id = op["id"]
    type = op["type"]

    cond do
      not id?(id) or id == "root" ->
        report(store, "invalid-id", ~s("add" needs a new, valid "id"))

      not is_binary(type) or type == "" ->
        report(store, "unknown-type", ~s("add" of "#{id}" has no "type"))

      existing = store.entries[id] ->
        add_again(store, existing, type, op)

      map_size(store.entries) > @limits.nodes ->
        report(store, "limit", "more than #{@limits.nodes} nodes")

      true ->
        create(store, id, type, op)
    end
  end

  defp add_again(store, existing, type, op) do
    same =
      if existing.type == :unknown,
        do: existing.props.sourceType == Text.shorten(type),
        else: Atom.to_string(existing.type) == type

    if same,
      do: merge_and_touch(store, existing, op),
      else: report(store, "duplicate-id", ~s("#{existing.id}" is already a #{existing.type}))
  end

  defp create(store, id, type, op) do
    {store, parent} = parent_for(store, id, op)
    component = Schema.component(type)

    store =
      if component,
        do: store,
        else: report(store, "unknown-type", ~s(unknown component "#{Text.shorten(type)}"))

    entry = %{
      id: id,
      type: if(component, do: component.type, else: :unknown),
      parent: parent.id,
      depth: parent.depth + 1,
      children: [],
      props:
        if(component,
          do: Schema.defaults(component),
          else: %{sourceType: Text.shorten(type)}
        ),
      chosen: nil
    }

    {store, entry, _} = merge(store, entry, op)
    store = put_entry(store, entry)
    store = put_entry(store, %{parent | children: [id | parent.children]})
    store |> note(:added, id) |> touch(parent.id)
  end

  defp parent_for(store, id, op) do
    root = store.entries["root"]

    case Map.fetch(op, "parent") do
      :error ->
        {store, root}

      {:ok, wanted} ->
        wanted = is_binary(wanted) && store.entries[wanted]

        cond do
          !wanted or not Schema.container?(wanted.type) ->
            {report(store, "unknown-parent", ~s("#{id}" has no usable parent; placed under root)),
             root}

          wanted.depth >= @limits.depth ->
            {report(store, "limit", ~s("#{id}" is nested too deeply; placed under root)), root}

          true ->
            {store, wanted}
        end
    end
  end

  # Store the props of an `add` or `set`. Returns whether anything changed.
  defp merge(store, entry, op) do
    specs = Schema.specs(entry.type)

    case Map.fetch(op, "props") do
      {:ok, raw} when specs != nil -> merge_props(store, entry, specs, raw)
      _ -> {store, entry, false}
    end
  end

  defp merge_props(store, entry, specs, {:object, keys, raw}) do
    {store, props, changed} =
      Enum.reduce(keys, {store, entry.props, false}, fn key, {store, props, changed} ->
        case specs do
          %{^key => spec} ->
            merge_prop(store, entry, spec, raw[key], {props, changed})

          _ ->
            message = ~s(#{entry.type} has no prop "#{key}")
            {report(store, "unknown-prop", message), props, changed}
        end
      end)

    {store, %{entry | props: props}, changed}
  end

  defp merge_props(store, entry, _, _) do
    message = ~s("props" of "#{entry.id}" is not an object)
    {report(store, "invalid-prop", message), entry, false}
  end

  defp merge_prop(store, entry, spec, raw, {props, changed}) do
    message = ~s(#{entry.type} "#{entry.id}": bad value for "#{spec.key}")

    {result, notes} =
      case raw do
        nil ->
          {{:ok, Schema.default(spec)}, []}

        _ ->
          case Schema.read(spec, raw) do
            {:ok, value, notes} -> {{:ok, value}, notes}
            {:error, notes} -> {:error, notes ++ ["invalid-prop"]}
          end
      end

    store = Enum.reduce(notes, store, &report(&2, &1, message))

    with {:ok, value} <- result,
         true <- different?(spec, props[spec.key], value) do
      {store, Map.put(props, spec.key, value), true}
    else
      _ -> {store, props, changed}
    end
  end

  # An array the stream sends is always new to the TypeScript store, which compares references.
  defp different?(%{kind: kind}, current, value) when kind in [:strings, :rows, :options],
    do: not (current == nil and value == nil)

  defp different?(_, current, value), do: current != value

  defp merge_and_touch(store, entry, op) do
    case merge(store, entry, op) do
      {store, entry, true} -> store |> put_entry(entry) |> touch(entry.id)
      {store, _, false} -> store
    end
  end

  # The node an operation names, or the store with the reason there is none.
  defp find(store, op) do
    case Map.fetch(op, "id") do
      {:ok, "root"} ->
        {:error, report(store, "invalid-id", "the root cannot be changed")}

      found ->
        entry =
          case found do
            {:ok, id} when is_binary(id) -> store.entries[id]
            _ -> nil
          end

        if entry,
          do: {:ok, entry},
          else: {:error, report(store, "unknown-id", "no node #{quoted(op, "id")}")}
    end
  end

  defp set(store, op) do
    case find(store, op) do
      {:ok, entry} -> merge_and_touch(store, entry, op)
      {:error, store} -> store
    end
  end

  defp append(store, op) do
    case find(store, op) do
      {:ok, entry} ->
        if specs = Schema.specs(entry.type), do: grow(store, entry, specs, op), else: store

      {:error, store} ->
        store
    end
  end

  defp grow(store, entry, specs, op) do
    prop = op["prop"]

    case is_binary(prop) && specs[prop] do
      spec when spec in [false, nil] ->
        report(store, "unknown-prop", "#{entry.type} has no prop #{quoted(op, "prop")}")

      spec ->
        message = ~s(#{entry.type} "#{entry.id}": bad value appended to "#{prop}")
        current = entry.props[spec.key]

        # `null` is not a value to append, and no reader takes it.
        case Schema.append(spec, current, Map.get(op, "value")) do
          {:ok, value, notes} ->
            store = Enum.reduce(notes, store, &report(&2, &1, message))

            if spec.kind == :string and value == current do
              store
            else
              entry = %{entry | props: Map.put(entry.props, spec.key, value)}
              store |> put_entry(entry) |> touch(entry.id)
            end

          {:error, notes} ->
            Enum.reduce(notes ++ ["invalid-prop"], store, &report(&2, &1, message))
        end
    end
  end

  defp remove(store, op) do
    case find(store, op) do
      {:ok, entry} ->
        parent = store.entries[entry.parent]
        store = put_entry(store, %{parent | children: List.delete(parent.children, entry.id)})
        store |> touch(parent.id) |> drop([entry.id])

      {:error, store} ->
        store
    end
  end

  # A breadth-first walk of the subtree, so that ids are reported in that order.
  defp drop(store, []), do: store

  defp drop(store, level) do
    below = Enum.flat_map(level, &Enum.reverse(store.entries[&1].children))

    store =
      Enum.reduce(level, store, fn id, store ->
        store = %{
          store
          | entries: Map.delete(store.entries, id),
            nodes: Map.delete(store.nodes, id),
            updated: Map.delete(store.updated, id)
        }

        # A node the renderer never saw is not reported as removed.
        if Map.has_key?(store.added, id),
          do: %{store | added: Map.delete(store.added, id)},
          else: note(store, :removed, id)
      end)

    drop(store, below)
  end

  defp put_entry(store, entry),
    do: %{store | entries: Map.put(store.entries, entry.id, entry)}

  defp note(store, set, id) do
    ids = Map.fetch!(store, set)

    if Map.has_key?(ids, id),
      do: store,
      else: Map.put(%{store | clock: store.clock + 1}, set, Map.put(ids, id, store.clock))
  end

  defp touch(store, id) do
    store = invalidate(store, id)
    if Map.has_key?(store.added, id), do: store, else: note(store, :updated, id)
  end

  defp invalidate(store, nil), do: store

  defp invalidate(store, id) do
    %{store | nodes: Map.delete(store.nodes, id)}
    |> invalidate(store.entries[id].parent)
  end

  defp report(%{diagnostic_count: count} = store, _, _) when count >= @limits.diagnostics,
    do: store

  defp report(store, code, message) do
    %{
      store
      | diagnostics: [%{line: store.line, code: code, message: message} | store.diagnostics],
        diagnostic_count: store.diagnostic_count + 1,
        dirty: true
    }
  end

  # A wire value quoted in a message, as the TypeScript store quotes it.
  defp quoted(op, key) do
    case Map.fetch(op, key) do
      :error -> "(undefined)"
      {:ok, text} when is_binary(text) -> ~s("#{Text.shorten(text)}")
      {:ok, value} when is_boolean(value) -> "(boolean)"
      {:ok, value} when is_number(value) or value in [:infinity, :neg_infinity] -> "(number)"
      {:ok, _} -> "(object)"
    end
  end

  defp commit(store, cause) do
    update = %{
      revision: store.revision,
      cause: cause,
      added: ids(store.added),
      updated: ids(store.updated),
      removed: ids(store.removed)
    }

    if not store.dirty and update.added == [] and update.updated == [] and
         update.removed == [] do
      # The root may not be built yet: a store is new, or a commit changed nothing.
      {store, update}
    else
      {root, nodes} = build("root", store.entries, store.nodes)

      store = %{
        store
        | revision: store.revision + 1,
          root: root,
          nodes: nodes,
          added: %{},
          updated: %{},
          removed: %{},
          clock: 0,
          dirty: false
      }

      {store, %{update | revision: store.revision}}
    end
  end

  defp ids(set), do: set |> Enum.sort_by(&elem(&1, 1)) |> Enum.map(&elem(&1, 0))

  defp build(id, entries, nodes) do
    case nodes do
      %{^id => node} ->
        {node, nodes}

      _ ->
        entry = entries[id]

        # Stored newest first, so this builds them last to first and keeps the order.
        {children, nodes} =
          Enum.reduce(entry.children, {[], nodes}, fn child, {built, nodes} ->
            {node, nodes} = build(child, entries, nodes)
            {[node | built], nodes}
          end)

        node = %Node{
          id: id,
          type: entry.type,
          props: public(entry),
          children: children,
          value: value_of(entry)
        }

        {node, Map.put(nodes, id, node)}
    end
  end

  # An array still at its default is stored as nil.
  defp public(%{type: :list, props: props}), do: %{props | items: props.items || []}

  defp public(%{type: :table, props: props}),
    do: %{props | columns: props.columns || [], rows: props.rows || []}

  defp public(%{type: :select, props: props}), do: %{props | options: props.options || []}
  defp public(%{props: props}), do: props
end
