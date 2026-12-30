defmodule StreamUiPhoenix.Lines do
  @moduledoc """
  The framing rules: split on `\\n`, drop a byte order mark before the first line, and keep no line
  over the cap. A chunk may end anywhere, even inside a code point. A line over the cap comes back
  as `nil`.
  """
  alias StreamUiPhoenix.{Schema, Text}

  @enforce_keys []
  defstruct buffer: "", discarding: false, first: true

  @type t :: %__MODULE__{buffer: binary(), discarding: boolean(), first: boolean()}
  @type line :: binary() | nil

  # No code point is longer, so a buffer past this is certainly over the cap.
  @max_bytes Schema.limits().line * 4

  @doc "Feed the next chunk. Returns the splitter and the lines the chunk completed."
  @spec push(t(), binary()) :: {t(), [line()]}
  def push(%__MODULE__{} = splitter, chunk) do
    {complete, [rest]} = chunk |> :binary.split("\n", [:global]) |> Enum.split(-1)

    {lines, splitter} =
      Enum.map_reduce(complete, splitter, fn tail, splitter -> finish(splitter, tail) end)

    {hold(splitter, rest), lines}
  end

  @doc "The stream closed: the unterminated last line, if there is one."
  @spec close(t()) :: {t(), [line()]}
  def close(%__MODULE__{buffer: "", discarding: false} = splitter), do: {splitter, []}

  def close(splitter) do
    {line, splitter} = finish(splitter, "")
    {splitter, [line]}
  end

  defp hold(%{discarding: true} = splitter, _), do: splitter

  defp hold(splitter, rest) do
    buffer = splitter.buffer <> rest

    # Certainly too long, whatever follows: stop holding it.
    if byte_size(buffer) > @max_bytes,
      do: %{splitter | buffer: "", discarding: true},
      else: %{splitter | buffer: buffer}
  end

  defp finish(splitter, tail) do
    line = splitter.buffer <> tail

    line =
      case line do
        <<0xEF, 0xBB, 0xBF, rest::binary>> when splitter.first -> rest
        _ -> line
      end

    over = splitter.discarding or Text.exceeds?(line, Schema.limits().line)

    {if(over, do: nil, else: line), %{splitter | buffer: "", discarding: false, first: false}}
  end
end
