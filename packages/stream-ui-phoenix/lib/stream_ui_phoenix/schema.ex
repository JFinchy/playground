defmodule StreamUiPhoenix.Schema do
  @moduledoc """
  The component set and the caps, loaded from `@techstore/stream-ui`'s `fixtures/schema.json` at
  compile time, so that they cannot drift. A new prop *kind* stops the compiler, and needs code.
  """
  alias StreamUiPhoenix.{JSON, Text}

  @path Path.expand("../../../stream-ui/fixtures/schema.json", __DIR__)
  @external_resource @path

  {:ok, {:object, _, schema}} = @path |> File.read!() |> JSON.decode()

  plain = fn
    {:object, keys, map}, plain ->
      Map.new(keys, &{String.to_atom(&1), plain.(map[&1], plain)})

    list, plain when is_list(list) ->
      Enum.map(list, &plain.(&1, plain))

    value, _ ->
      value
  end

  @version schema["version"]
  @limits plain.(schema["limits"], plain)

  kinds = %{
    "string" => :string,
    "enum" => :enum,
    "boolean" => :boolean,
    "number" => :number,
    "integer" => :integer,
    "positive-number" => :positive_number,
    "optional-number" => :optional_number,
    "currency" => :currency,
    "image-url" => :image_url,
    "cell" => :cell,
    "strings" => :strings,
    "rows" => :rows,
    "options" => :options
  }

  {:object, type_names, components} = schema["components"]

  @types Enum.map(type_names, &String.to_atom/1)
  @components Map.new(type_names, fn type ->
                {:object, _, component} = components[type]
                {:object, names, props} = component["props"]

                props =
                  for name <- names do
                    {:object, _, spec} = props[name]

                    {name,
                     %{
                       key: String.to_atom(name),
                       kind: Map.fetch!(kinds, spec["kind"]),
                       default: spec["default"],
                       values: spec["values"],
                       min: spec["min"],
                       max: spec["max"],
                       appendable: spec["appendable"]
                     }}
                  end

                {type,
                 %{
                   type: String.to_atom(type),
                   container: component["container"],
                   props: Map.new(props)
                 }}
              end)

  @arrays [:strings, :rows, :options]

  def version, do: @version
  def limits, do: @limits
  def types, do: @types

  @doc "The component a wire `type` names, or nil."
  def component(name), do: Map.get(@components, name)

  def container?(type) when type in [:root, :unknown], do: true
  def container?(type), do: @components[Atom.to_string(type)].container

  @doc "The specs of a type's props by wire name, or nil for `root` and `unknown`."
  def specs(type) when type in [:root, :unknown], do: nil
  def specs(type), do: @components[Atom.to_string(type)].props

  @doc """
  The props of a new node. An array at its default is stored as `nil`: the TypeScript store tells
  that shared empty array from one the stream sent, and so must this one.
  """
  def defaults(component) do
    Map.new(component.props, fn
      {_, %{kind: kind, key: key}} when kind in @arrays -> {key, nil}
      {_, %{key: key, default: default}} -> {key, default}
    end)
  end

  @doc "What a `null` stores."
  def default(%{kind: kind}) when kind in @arrays, do: nil
  def default(%{default: default}), do: default

  @doc """
  The value to store for a wire value: `{:ok, value, notes}`, or `{:error, notes}` if it is
  unusable. `notes` are the codes to report, in order: a value may be usable only in part.
  """
  def read(spec, raw) do
    case value(spec, raw, []) do
      {:ok, value, notes} -> {:ok, value, Enum.reverse(notes)}
      {:error, notes} -> {:error, Enum.reverse(notes)}
    end
  end

  @doc "`current` grown by a wire value, in the shape `read/2` returns."
  def append(%{appendable: false}, _, _), do: {:error, []}

  def append(%{kind: :string} = spec, current, raw) when is_binary(raw),
    do: read(spec, current <> raw)

  def append(%{kind: :string}, _, _), do: {:error, []}

  def append(%{kind: kind} = spec, current, raw) do
    case entries(kind, raw, []) do
      {:ok, entries, notes} ->
        {value, notes} = finish(spec, (current || []) ++ entries, notes)
        {:ok, value, Enum.reverse(notes)}

      {:error, notes} ->
        {:error, Enum.reverse(notes)}
    end
  end

  # Notes are kept newest first.
  defp value(%{kind: :string}, raw, notes) when is_binary(raw) do
    {text, notes} = clip(raw, notes)
    {:ok, text, notes}
  end

  defp value(%{kind: :enum, values: values}, raw, notes) do
    if raw in values, do: {:ok, raw, notes}, else: {:error, notes}
  end

  defp value(%{kind: :boolean}, raw, notes) when is_boolean(raw), do: {:ok, raw, notes}

  defp value(%{kind: kind} = spec, raw, notes)
       when kind in [:number, :integer, :positive_number, :optional_number] and is_number(raw) do
    # A number with no fraction is already an integer, but one past 2^53 is a float.
    fits =
      (spec.min == nil or raw >= spec.min) and (spec.max == nil or raw <= spec.max) and
        (kind != :integer or raw == trunc(raw)) and (kind != :positive_number or raw > 0)

    if fits, do: {:ok, raw, notes}, else: {:error, notes}
  end

  defp value(%{kind: :currency}, <<a, b, c>> = raw, notes)
       when a in ?A..?Z and b in ?A..?Z and c in ?A..?Z,
       do: {:ok, raw, notes}

  defp value(%{kind: :image_url}, raw, notes) when is_binary(raw) do
    if image_url?(raw), do: {:ok, raw, notes}, else: {:error, notes}
  end

  defp value(%{kind: :cell}, raw, notes), do: cell(raw, notes)

  defp value(%{kind: kind} = spec, raw, notes) when kind in @arrays do
    case entries(kind, raw, notes) do
      {:ok, entries, notes} ->
        {value, notes} = finish(spec, entries, notes)
        {:ok, value, notes}

      error ->
        error
    end
  end

  defp value(_, _, notes), do: {:error, notes}

  defp clip(text, notes) do
    if Text.exceeds?(text, @limits.string),
      do: {Text.take(text, @limits.string), ["limit" | notes]},
      else: {text, notes}
  end

  defp cell(raw, notes) when is_binary(raw) do
    {text, notes} = clip(raw, notes)
    {:ok, text, notes}
  end

  defp cell(raw, notes) when is_boolean(raw) or is_number(raw), do: {:ok, raw, notes}
  defp cell(_, notes), do: {:error, notes}

  # Printable ASCII without space or backslash, plus anything above ASCII. Browsers strip or
  # rewrite the rest, which can turn a same-origin path into another host.
  defp image_url?(""), do: true

  defp image_url?(url) do
    not Text.exceeds?(url, @limits.string) and
      (Regex.match?(~r"\Adata:image/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}\z", url) or
         (Regex.match?(~r"\A(https?://[^\n\r\x{2028}\x{2029}]|/(?!/))"u, url) and
            not Regex.match?(~r"[^!-~\x{80}-\x{10FFFF}]|\\"u, url)))
  end

  defp entries(kind, raw, notes) when is_list(raw) do
    {entries, notes} =
      Enum.reduce(raw, {[], notes}, fn item, {entries, notes} ->
        case entry(kind, item, notes) do
          {:ok, entry, notes} -> {[entry | entries], notes}
          {:error, notes} -> {entries, ["invalid-prop" | notes]}
        end
      end)

    {:ok, Enum.reverse(entries), notes}
  end

  defp entries(_, _, notes), do: {:error, notes}

  defp entry(:strings, raw, notes) when is_binary(raw) do
    {text, notes} = clip(raw, notes)
    {:ok, text, notes}
  end

  defp entry(:rows, raw, notes) when is_list(raw) do
    {raw, notes} = cap(raw, notes, @limits.columns)

    {cells, notes} =
      Enum.map_reduce(raw, notes, fn
        nil, notes ->
          {nil, notes}

        item, notes ->
          case cell(item, notes) do
            {:ok, value, notes} -> {value, notes}
            {:error, notes} -> {nil, ["invalid-prop" | notes]}
          end
      end)

    {:ok, cells, notes}
  end

  defp entry(:options, raw, notes) do
    {value, label} =
      case raw do
        text when is_binary(text) -> {text, nil}
        {:object, _, map} -> {map["value"], map["label"]}
        _ -> {nil, nil}
      end

    if is_binary(value) and value != "" do
      {clipped, notes} = clip(value, notes)
      {label, notes} = clip(if(is_binary(label), do: label, else: value), notes)
      {:ok, %{value: clipped, label: label}, notes}
    else
      {:error, notes}
    end
  end

  defp entry(_, _, notes), do: {:error, notes}

  # An option value is offered once.
  defp finish(%{kind: :options}, options, notes) do
    {kept, {_, notes}} =
      Enum.flat_map_reduce(options, {MapSet.new(), notes}, fn option, {seen, notes} ->
        if MapSet.member?(seen, option.value),
          do: {[], {seen, ["invalid-prop" | notes]}},
          else: {[option], {MapSet.put(seen, option.value), notes}}
      end)

    cap(kept, notes, @limits.items)
  end

  # An array may have a tighter bound of its own than the shared one.
  defp finish(spec, entries, notes), do: cap(entries, notes, spec.max || @limits.items)

  defp cap(entries, notes, max) do
    case Enum.split(entries, max) do
      {all, []} -> {all, notes}
      {kept, _} -> {kept, ["limit" | notes]}
    end
  end
end
